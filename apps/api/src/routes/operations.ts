import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { csvTexts, noteTexts } from '../i18n/records.js';
import { pool } from '../db/pool.js';
import { withReminder } from '../services/balanceReminders.js';
import { romeDate } from '../services/plannedDueReminders.js';
import { rebalanceEntries, recordOperation, transferEntries, validateDistribution } from '../services/ledger.js';
import { sendDomainError } from '../http/errors.js';
import { centsSchema } from '../http/validation.js';
import { bucketLogoVersionColumnB } from '../services/bucketLogo.js';
import { marketValueColumnB } from './valuations.js';
import { movementsCsv, type MovementRow } from '../services/csvExport.js';

/** More lines than this is refused instead of building a huge response in memory. */
const EXPORT_MAX_ROWS = 100_000;
const exportFilters = z.object({
  bucketId: z.string().uuid().optional(),
  year: z.coerce.number().int().min(2000).max(9999).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  kind: z.enum(['transfer', 'distribution', 'adjustment', 'rebalance']).optional(),
  q: z.string().trim().max(100).optional(),
});

const common = { note: z.string().max(300).optional(), idempotencyKey: z.string().uuid() };
const transferSchema = z.object({ fromBucketId: z.string().uuid(), toBucketId: z.string().uuid(), amountCents: centsSchema, ...common });
const distributionSchema = z.object({ totalCents: centsSchema, entries: z.array(z.object({ bucketId: z.string().uuid(), amountCents: centsSchema })).max(200), ...common });
const rebalanceSchema = z.object({
  bucketIds: z.array(z.string().uuid()).min(1).max(200), targetTotalCents: centsSchema, ...common,
}).refine((input) => new Set(input.bucketIds).size === input.bucketIds.length, 'Invalid rebalance buckets');

/**
 * Year/month filters on `occurred_at` in the Europe/Rome calendar. With both
 * (or only the year) they are plain ranges, so the (user, date) index can be
 * used; a month alone, across every year, has no range and keeps the
 * extraction. Month ends are built from the next month's first day, not by
 * adding an interval, so daylight saving changes cannot move the boundary.
 */
function periodFilters(year: number | undefined, month: number | undefined, bind: (value: unknown) => string): string[] {
  const start = (y: string, m: string) => `make_timestamptz(${y}::int, ${m}::int, 1, 0, 0, 0, 'Europe/Rome')`;
  if (year !== undefined && month !== undefined) {
    const [nextYear, nextMonth] = month === 12 ? [year + 1, 1] : [year, month + 1];
    return [`o.occurred_at >= ${start(bind(year), bind(month))} AND o.occurred_at < ${start(bind(nextYear), bind(nextMonth))}`];
  }
  if (year !== undefined) return [`o.occurred_at >= ${start(bind(year), bind(1))} AND o.occurred_at < ${start(bind(year + 1), bind(1))}`];
  if (month !== undefined) return [`EXTRACT(MONTH FROM o.occurred_at AT TIME ZONE 'Europe/Rome') = ${bind(month)}::int`];
  return [];
}

async function transact(request: any, reply: any, kind: 'transfer' | 'distribution', entries: any[], note: string | undefined, key: string) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const operationId = await recordOperation(client, request.userId, kind, entries, note, key);
    await client.query('COMMIT');
    return reply.code(201).send({ operationId });
  } catch (error: any) {
    await client.query('ROLLBACK');
    if (error?.code === '23505') return reply.code(200).send({ duplicate: true });
    return sendDomainError(reply, error);
  } finally { client.release(); }
}

export function registerOperationRoutes(app: FastifyInstance): void {
  app.post('/api/transfers', { preHandler: requireAuth }, async (request, reply) => {
    const input = transferSchema.parse(request.body);
    return transact(request, reply, 'transfer', transferEntries(input.fromBucketId, input.toBucketId, input.amountCents), input.note, input.idempotencyKey);
  });
  app.post('/api/distributions', { preHandler: requireAuth }, async (request, reply) => {
    const input = distributionSchema.parse(request.body);
    return transact(request, reply, 'distribution', validateDistribution(input.entries, input.totalCents), input.note, input.idempotencyKey);
  });
  app.post('/api/rebalances', { preHandler: requireAuth }, async (request, reply) => {
    const input = rebalanceSchema.parse(request.body);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query<{ id: string; balanceCents: string }>(
        `SELECT id,balance_cents::text AS "balanceCents" FROM buckets
         WHERE user_id=$1 AND archived_at IS NULL AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
        [request.userId, input.bucketIds],
      );
      if (result.rowCount !== input.bucketIds.length) throw new Error('BUCKET_NOT_FOUND');
      const byId = new Map(result.rows.map((bucket) => [bucket.id, bucket]));
      const buckets = input.bucketIds.map((bucketId) => byId.get(bucketId)!);
      const entries = rebalanceEntries(buckets, input.targetTotalCents);
      const operationId = await recordOperation(client, request.userId, 'rebalance', entries, input.note ?? noteTexts(request.locale).rebalance, input.idempotencyKey);
      await client.query('COMMIT');
      return reply.code(201).send({ operationId });
    } catch (error: any) {
      await client.query('ROLLBACK');
      if (error?.code === '23505') return reply.code(200).send({ duplicate: true });
      return sendDomainError(reply, error);
    } finally { client.release(); }
  });
  app.get('/api/operations', { preHandler: requireAuth }, async (request) => {
    const query = z.object({ bucketId: z.string().uuid().optional(), year: z.coerce.number().int().min(2000).max(9999).optional(), month: z.coerce.number().int().min(1).max(12).optional(), limit: z.coerce.number().int().min(1).max(100).default(30), offset: z.coerce.number().int().min(0).default(0) }).parse(request.query);
    // Only fixed fragments are added to the SQL text; every value is bound.
    const values: unknown[] = [request.userId];
    const bind = (value: unknown) => `$${values.push(value)}`;
    const filters = periodFilters(query.year, query.month, bind);
    if (query.bucketId) filters.push(`EXISTS (SELECT 1 FROM operation_entries x WHERE x.operation_id=o.id AND x.bucket_id=${bind(query.bucketId)}::uuid)`);
    const limit = bind(query.limit + 1);
    const offset = bind(query.offset);
    const [result, years] = await Promise.all([
      // The page is cut from the (user, date) index first and only its few
      // operations get their entries, so the cost follows the page size and
      // not the whole history.
      pool.query(
      `SELECT o.id, o.kind, o.note, o.occurred_at AS "occurredAt", x.entries
       FROM (
         SELECT o.id, o.kind, o.note, o.occurred_at FROM operations o
         WHERE o.user_id=$1 AND EXISTS (SELECT 1 FROM operation_entries e0 WHERE e0.operation_id=o.id)
           ${filters.map((filter) => `AND ${filter}`).join('\n           ')}
         ORDER BY o.occurred_at DESC, o.id DESC LIMIT ${limit}::int OFFSET ${offset}::int
       ) o
       CROSS JOIN LATERAL (
         SELECT json_agg(json_build_object('bucketId', b.id, 'bucketName', b.name, 'bucketIcon', b.icon, 'bucketType', b.type,
           'amountCents', e.amount_cents::text, 'balanceAfterCents', e.balance_after_cents::text) ORDER BY e.id) AS entries
         FROM operation_entries e JOIN buckets b ON b.id=e.bucket_id WHERE e.operation_id=o.id
       ) x
       ORDER BY o.occurred_at DESC, o.id DESC`, values,
      ),
      // First and last year come straight from the index; only the years in
      // between are probed, instead of reading every operation.
      pool.query<{ year: number }>(
        `WITH bounds AS (
           SELECT EXTRACT(YEAR FROM MIN(occurred_at) AT TIME ZONE 'Europe/Rome')::integer AS first_year,
                  EXTRACT(YEAR FROM MAX(occurred_at) AT TIME ZONE 'Europe/Rome')::integer AS last_year
           FROM operations WHERE user_id=$1
         )
         SELECT y AS year FROM bounds, generate_series(bounds.first_year, bounds.last_year) AS y
         WHERE EXISTS (
           SELECT 1 FROM operations o WHERE o.user_id=$1
             AND o.occurred_at >= make_timestamptz(y, 1, 1, 0, 0, 0, 'Europe/Rome')
             AND o.occurred_at < make_timestamptz(y + 1, 1, 1, 0, 0, 0, 'Europe/Rome')
         )
         ORDER BY y DESC`, [request.userId],
      ),
    ]);
    return { operations: result.rows.slice(0, query.limit), hasMore: result.rows.length > query.limit, availableYears: years.rows.map((row) => row.year) };
  });
  // The movements as a CSV file, with the same filters as the history screen.
  // A bucket filter keeps only that bucket's lines, so a column adds up.
  const exportMovements = async (request: FastifyRequest, reply: FastifyReply, input: unknown) => {
    const query = exportFilters.parse(input);
    const values: unknown[] = [request.userId];
    const bind = (value: unknown) => `$${values.push(value)}`;
    const filters = periodFilters(query.year, query.month, bind);
    if (query.bucketId) filters.push(`e.bucket_id=${bind(query.bucketId)}::uuid`);
    if (query.kind) filters.push(`o.kind=${bind(query.kind)}::operation_kind`);
    if (query.q) {
      const needle = bind(query.q);
      filters.push(`(position(lower(${needle}) in lower(COALESCE(o.note,''))) > 0 OR EXISTS (
        SELECT 1 FROM operation_entries x JOIN buckets xb ON xb.id=x.bucket_id
        WHERE x.operation_id=o.id AND position(lower(${needle}) in lower(xb.name)) > 0))`);
    }
    const result = await pool.query<MovementRow>(
      `SELECT to_char(o.occurred_at AT TIME ZONE 'Europe/Rome','DD/MM/YYYY') AS day,
              to_char(o.occurred_at AT TIME ZONE 'Europe/Rome','HH24:MI') AS time,
              o.kind, b.name AS "bucketName", e.amount_cents::text AS "amountCents",
              e.balance_after_cents::text AS "balanceAfterCents", o.note
         FROM operations o
         JOIN operation_entries e ON e.operation_id=o.id
         JOIN buckets b ON b.id=e.bucket_id
        WHERE o.user_id=$1
          ${filters.map((filter) => `AND ${filter}`).join('\n          ')}
        ORDER BY o.occurred_at DESC, o.id DESC, e.amount_cents, e.id
        LIMIT ${EXPORT_MAX_ROWS + 1}`, values,
    );
    if (result.rows.length > EXPORT_MAX_ROWS) return reply.code(413).send({ error: 'EXPORT_TOO_LARGE' });
    const stamp = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
    return reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="${csvTexts(request.locale).fileName}-${stamp}.csv"`)
      .send(movementsCsv(result.rows, request.locale));
  };
  // I filtri viaggiano nel corpo: il testo cercato contiene note e nomi dei
  // bucket, e un indirizzo finisce nei log di ogni proxy lungo la strada.
  app.post('/api/operations/export', { preHandler: requireAuth }, (request, reply) => exportMovements(request, reply, request.body));
  // Solo per le app rimaste aperte dalla versione precedente.
  app.get('/api/operations/export', { preHandler: requireAuth }, (request, reply) => exportMovements(request, reply, request.query));
  app.get('/api/trends', { preHandler: requireAuth }, async (request) => {
    const result = await pool.query<{ month: string; buckets: any[] }>(
      // The balance at the end of a month is today's balance minus what moved
      // after it. Movements are summed once per bucket and month, and only for
      // the months the chart shows, instead of once per month and bucket over
      // the whole history. MATERIALIZED keeps PostgreSQL from folding the CTE
      // back into a per-row lookup, which would bring the old cost back.
      `WITH first_month AS (
         SELECT date_trunc('month', MIN(occurred_at)) AS value FROM operations WHERE user_id=$1
       ), months AS (
         SELECT generate_series(
           GREATEST((SELECT value FROM first_month), date_trunc('month', now()) - interval '35 months'),
           date_trunc('month', now()), interval '1 month'
         ) AS month_start
       ), monthly_changes AS MATERIALIZED (
         SELECT e.bucket_id, date_trunc('month', o.occurred_at) AS change_month, SUM(e.amount_cents) AS change_cents
         FROM operations o JOIN operation_entries e ON e.operation_id=o.id
         WHERE o.user_id=$1 AND o.occurred_at >= (SELECT MIN(month_start) FROM months) + interval '1 month'
         GROUP BY e.bucket_id, date_trunc('month', o.occurred_at)
       )
       SELECT to_char(months.month_start, 'YYYY-MM') AS month,
              COALESCE(json_agg(json_build_object(
                'id', b.id, 'name', b.name, 'type', b.type, 'color', b.color,
                'includeInTotal', b.include_in_total, 'institution', b.institution,
                'balanceCents', (b.balance_cents - COALESCE((
                  SELECT SUM(c.change_cents) FROM monthly_changes c
                  WHERE c.bucket_id=b.id AND c.change_month > months.month_start
                ), 0))::text
              ) ORDER BY b.sort_order) FILTER (WHERE b.id IS NOT NULL), '[]') AS buckets
       FROM months LEFT JOIN buckets b ON b.user_id=$1 AND b.archived_at IS NULL
         AND b.created_at < months.month_start + interval '1 month'
       GROUP BY months.month_start ORDER BY months.month_start`,
      [request.userId],
    );
    return { months: result.rows.map((row) => ({
      month: row.month,
      buckets: row.buckets,
      totalCents: row.buckets.filter((bucket) => bucket.includeInTotal).reduce((sum, bucket) => sum + BigInt(bucket.balanceCents), 0n).toString(),
    })) };
  });
  app.get('/api/dashboard', { preHandler: requireAuth }, async (request) => {
    const buckets = await pool.query(
      `WITH current_month AS (
         SELECT date_trunc('month',now() AT TIME ZONE 'Europe/Rome')::date AS value
       )
       SELECT b.id,b.name,b.description,b.type,b.balance_cents::text AS "balanceCents",b.currency,b.icon,b.color,
              b.monthly_target_cents::text AS "monthlyTargetCents",b.sort_order AS "sortOrder",
              b.include_in_total AS "includeInTotal",
              ${bucketLogoVersionColumnB}, b.logo_background AS "logoBackground", b.withdrawal_protected AS "withdrawalProtected", b.value_tracking AS "valueTracking",
              b.update_reminder_months AS "reminderMonths",to_char(b.update_reminder_start_on,'YYYY-MM-DD') AS "reminderStartOn",
              to_char(b.balance_confirmed_at AT TIME ZONE 'Europe/Rome','YYYY-MM-DD') AS "balanceConfirmedOn",
              b.institution,b.product_type AS "productType",b.account_reference AS "accountReference",
              b.goal_target_cents::text AS "goalTargetCents",b.goal_date::text AS "goalDate",
              ${marketValueColumnB},
              COALESCE(monthly.change_cents,0)::text AS "monthlyChangeCents"
              ,COALESCE((
                SELECT SUM(GREATEST(COALESCE(o.amount_cents,p.amount_cents)-COALESCE(payments.amount_cents,0),0))
                FROM planned_expenses p
                LEFT JOIN planned_expense_occurrences o
                  ON o.planned_expense_id=p.id AND o.user_id=p.user_id AND o.period=current_month.value
                LEFT JOIN LATERAL (
                  SELECT COALESCE(SUM(pp.amount_cents),0) AS amount_cents
                  FROM planned_expense_payments pp WHERE pp.occurrence_id=o.id AND pp.user_id=p.user_id
                ) payments ON TRUE
                LEFT JOIN LATERAL (
                  SELECT included_in_estimated_total
                  FROM planned_expense_estimated_total_visibility
                  WHERE planned_expense_id=p.id AND user_id=p.user_id AND effective_month<=current_month.value
                  ORDER BY effective_month DESC LIMIT 1
                ) visibility ON TRUE
                WHERE p.user_id=b.user_id AND p.bucket_id=b.id AND p.archived_at IS NULL
                  AND COALESCE(visibility.included_in_estimated_total,true)
                  -- A closed occurrence has already affected the bucket balance
                  -- through its payments, so it must not reserve its estimate again.
                  AND COALESCE(o.status,'open')='open'
                  AND (
                    (p.frequency='monthly' AND p.start_month<=current_month.value
                      AND (p.duration_months IS NULL OR (p.start_month+(p.duration_months||' months')::interval)::date>current_month.value))
                    OR (p.frequency IN ('bimonthly','quarterly','semiannual','annual') AND p.start_month<=current_month.value
                      AND (
                        (EXTRACT(YEAR FROM current_month.value)::integer*12+EXTRACT(MONTH FROM current_month.value)::integer)
                        -(EXTRACT(YEAR FROM p.start_month)::integer*12+EXTRACT(MONTH FROM p.start_month)::integer)
                      )%CASE p.frequency WHEN 'bimonthly' THEN 2 WHEN 'quarterly' THEN 3 WHEN 'semiannual' THEN 6 ELSE 12 END=0)
                    OR (p.frequency='once' AND p.start_month=current_month.value)
                  )
              ),0)::text AS "plannedExpenseCents"
       FROM buckets b CROSS JOIN current_month
       -- This month's movements come from the (user, date) index and are summed
       -- once per bucket, instead of walking every entry of every bucket.
       LEFT JOIN (
         SELECT e.bucket_id, SUM(e.amount_cents) AS change_cents
         FROM operations o JOIN operation_entries e ON e.operation_id=o.id
         WHERE o.user_id=$1 AND o.occurred_at >= date_trunc('month', now())
         GROUP BY e.bucket_id
       ) monthly ON monthly.bucket_id=b.id
       WHERE b.user_id=$1 AND b.archived_at IS NULL ORDER BY b.sort_order`,
      [request.userId],
    );
    const totalCents = buckets.rows.reduce((sum: bigint, row: any) => row.includeInTotal ? sum + BigInt(row.balanceCents) : sum, 0n).toString();
    const monthlyChangeCents = buckets.rows.reduce((sum: bigint, row: any) => row.includeInTotal ? sum + BigInt(row.monthlyChangeCents) : sum, 0n).toString();
    const today = romeDate(new Date());
    return { totalCents, monthlyChangeCents, buckets: buckets.rows.map((row) => withReminder(row, today)) };
  });
}
