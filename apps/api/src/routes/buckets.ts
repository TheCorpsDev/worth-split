import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireAuth } from '../auth.js';
import { revalueHoldings, VALUE_TRACKING } from '../services/holdings.js';
import { flowChoiceSchema } from '../domain/flows.js';
import { recordOperation } from '../services/ledger.js';
import { BUCKET_TYPES } from '../services/bucketTypes.js';
import { goalFields } from '../services/goals.js';
import { sendDomainError } from '../http/errors.js';
import { centsSchema } from '../http/validation.js';
import { updateReminderInput, withReminder } from '../services/balanceReminders.js';
import { romeDate } from '../services/plannedDueReminders.js';
import { canonicalInstitution, institutionFields } from '../services/institutions.js';
import { BUCKET_LOGO_MAX_DATA_URL_LENGTH, LOGO_BACKGROUNDS, BucketLogoError, bucketLogoVersionColumn, parseBucketLogo } from '../services/bucketLogo.js';

const id = z.string().uuid();
const bucketInput = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(300).nullish(),
  type: z.enum(BUCKET_TYPES),
  icon: z.string().trim().min(1).max(30),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  monthlyTargetCents: centsSchema.nullish(),
  // Absent: keep the stored logo (older clients never send it). null: remove it.
  logo: z.string().max(BUCKET_LOGO_MAX_DATA_URL_LENGTH).nullish(),
  // Absent keeps the stored choice.
  logoBackground: z.enum(LOGO_BACKGROUNDS).optional(),
  // Absent keeps the stored choice (older clients never send it).
  withdrawalProtected: z.boolean().optional(),
  // Absent keeps the stored choice; null stops following the value, without deleting anything.
  valueTracking: z.enum(VALUE_TRACKING).nullish(),
  ...institutionFields,
  updateReminder: updateReminderInput,
  ...goalFields,
});
const adjustment = z.object({
  mode: z.enum(['add', 'subtract', 'set']), amountCents: centsSchema, note: z.string().max(300).optional(), idempotencyKey: z.string().uuid(),
  // Come si conta in Andamento. Se manca decide il segno.
  countsAs: flowChoiceSchema.optional(),
});
const totalVisibility = z.object({ includeInTotal: z.boolean() });
const trendsVisibility = z.object({ inTrends: z.boolean() });

type ParsedLogo = { change: boolean; bytes: Buffer | null; mime: string | null };
/** Turns the optional `logo` field into the columns to write; throws BucketLogoError for a bad image. */
function logoChange(logo: string | null | undefined): ParsedLogo {
  if (logo === undefined) return { change: false, bytes: null, mime: null };
  if (logo === null) return { change: true, bytes: null, mime: null };
  const parsed = parseBucketLogo(logo);
  return { change: true, bytes: parsed.bytes, mime: parsed.mime };
}
function sendLogoError(reply: FastifyReply, error: unknown): FastifyReply | null {
  if (!(error instanceof BucketLogoError)) return null;
  return reply.code(error.code === 'BUCKET_LOGO_TOO_LARGE' ? 413 : 400).send({ error: error.code });
}

export function registerBucketRoutes(app: FastifyInstance): void {
  app.get('/api/buckets', { preHandler: requireAuth }, async (request) => {
    const result = await pool.query(
      `SELECT id, name, description, type, balance_cents::text AS "balanceCents", currency, icon, color, include_in_total AS "includeInTotal",
              update_reminder_months AS "reminderMonths",to_char(update_reminder_start_on,'YYYY-MM-DD') AS "reminderStartOn",
              to_char(balance_confirmed_at AT TIME ZONE 'Europe/Rome','YYYY-MM-DD') AS "balanceConfirmedOn",
              institution, product_type AS "productType", account_reference AS "accountReference",
              goal_target_cents::text AS "goalTargetCents", goal_date::text AS "goalDate",
              monthly_target_cents::text AS "monthlyTargetCents", sort_order AS "sortOrder", created_at AS "createdAt", updated_at AS "updatedAt",
              logo_background AS "logoBackground", withdrawal_protected AS "withdrawalProtected", value_tracking AS "valueTracking", ${bucketLogoVersionColumn}
       FROM buckets WHERE user_id = $1 AND archived_at IS NULL ORDER BY sort_order, created_at`, [request.userId],
    );
    const today = romeDate(new Date());
    return { buckets: result.rows.map((row) => withReminder(row, today)) };
  });

  app.post('/api/buckets', { preHandler: requireAuth }, async (request, reply) => {
    const input = bucketInput.parse(request.body);
    let logo: ParsedLogo;
    try { logo = logoChange(input.logo); } catch (error) { const sent = sendLogoError(reply, error); if (sent) return sent; throw error; }
    const order = await pool.query<{ next: number }>('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM buckets WHERE user_id = $1', [request.userId]);
    const institution = await canonicalInstitution(pool, request.userId, input.institution ?? null);
    const result = await pool.query(
      `INSERT INTO buckets (user_id, name, description, type, icon, color, monthly_target_cents, sort_order, logo, logo_mime, logo_updated_at,
                            institution, product_type, account_reference, logo_background, withdrawal_protected, update_reminder_months, update_reminder_start_on, goal_target_cents, goal_date, value_tracking)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CASE WHEN $9::bytea IS NULL THEN NULL ELSE now() END,$11,$12,$13,$14,$15,$16,$17::date,$18,$19,$20) RETURNING id`,
      [request.userId, input.name, input.description ?? null, input.type, input.icon, input.color, input.monthlyTargetCents ?? null, order.rows[0]!.next, logo.bytes, logo.mime,
        institution, input.productType ?? null, input.accountReference ?? null, input.logoBackground ?? 'auto', input.withdrawalProtected ?? false,
        input.updateReminder?.everyMonths ?? null, input.updateReminder?.startOn ?? null,
        input.goalTargetCents ?? null, input.goalDate ?? null, input.valueTracking ?? null],
    );
    return reply.code(201).send({ id: result.rows[0]!.id });
  });

  app.patch('/api/buckets/:id', { preHandler: requireAuth }, async (request, reply) => {
    const bucketId = id.parse((request.params as { id: string }).id);
    const input = bucketInput.parse(request.body);
    let logo: ParsedLogo;
    try { logo = logoChange(input.logo); } catch (error) { const sent = sendLogoError(reply, error); if (sent) return sent; throw error; }
    // Absent fields keep the stored value; the others replace it (null clears).
    const institutionSent = input.institution !== undefined;
    const institution = institutionSent ? await canonicalInstitution(pool, request.userId, input.institution ?? null, bucketId) : null;
    const result = await pool.query(
      `UPDATE buckets SET name=$1, description=$2, type=$3, icon=$4, color=$5, monthly_target_cents=$6,
         logo=CASE WHEN $9::boolean THEN $10::bytea ELSE logo END,
         logo_mime=CASE WHEN $9::boolean THEN $11::text ELSE logo_mime END,
         logo_updated_at=CASE WHEN NOT $9::boolean THEN logo_updated_at WHEN $10::bytea IS NULL THEN NULL ELSE now() END,
         institution=CASE WHEN $12::boolean THEN $13::text ELSE institution END,
         product_type=CASE WHEN $14::boolean THEN $15::text ELSE product_type END,
         account_reference=CASE WHEN $16::boolean THEN $17::text ELSE account_reference END,
         logo_background=COALESCE($18::text, logo_background),
         -- A different calendar is announced afresh; saving the same one is not.
         update_reminder_notified_on=CASE WHEN $19::boolean AND (update_reminder_months, update_reminder_start_on) IS DISTINCT FROM ($20::smallint, $21::date)
           THEN NULL ELSE update_reminder_notified_on END,
         update_reminder_months=CASE WHEN $19::boolean THEN $20::smallint ELSE update_reminder_months END,
         update_reminder_start_on=CASE WHEN $19::boolean THEN $21::date ELSE update_reminder_start_on END,
         goal_target_cents=CASE WHEN $22::boolean THEN $23::bigint ELSE goal_target_cents END,
         goal_date=CASE WHEN $24::boolean THEN $25::date ELSE goal_date END,
         withdrawal_protected=COALESCE($26::boolean, withdrawal_protected),
         value_tracking=CASE WHEN $27::boolean THEN $28::text ELSE value_tracking END,
         updated_at=now()
       WHERE id=$7 AND user_id=$8 AND archived_at IS NULL RETURNING id`,
      [input.name, input.description ?? null, input.type, input.icon, input.color, input.monthlyTargetCents ?? null, bucketId, request.userId, logo.change, logo.bytes, logo.mime,
        institutionSent, institution,
        input.productType !== undefined, input.productType ?? null,
        input.accountReference !== undefined, input.accountReference ?? null,
        input.logoBackground ?? null,
        input.updateReminder !== undefined, input.updateReminder?.everyMonths ?? null, input.updateReminder?.startOn ?? null,
        input.goalTargetCents !== undefined, input.goalTargetCents ?? null,
        input.goalDate !== undefined, input.goalDate ?? null,
        input.withdrawalProtected ?? null,
        input.valueTracking !== undefined, input.valueTracking ?? null],
    );
    // Back to the exchange: the securities kept meanwhile are worth today's prices at once.
    if (result.rowCount && input.valueTracking === 'automatic') await revalueHoldings(pool, bucketId);
    return result.rowCount ? reply.code(204).send() : reply.code(404).send({ error: 'BUCKET_NOT_FOUND' });
  });

  // A logo is part of the bucket, so only its owner can read it: unlike the
  // profile photo there is no administrator exception.
  app.get('/api/buckets/:id/logo', { preHandler: requireAuth }, async (request, reply) => {
    const bucketId = id.parse((request.params as { id: string }).id);
    const row = (await pool.query<{ logo: Buffer | null; mime: string | null }>(
      'SELECT logo, logo_mime AS mime FROM buckets WHERE id=$1 AND user_id=$2 AND archived_at IS NULL',
      [bucketId, request.userId],
    )).rows[0];
    if (!row?.logo || !row.mime) return reply.code(404).send({ error: 'BUCKET_LOGO_NOT_FOUND' });
    // The URL carries the version, so the browser may keep the image.
    return reply
      .header('content-type', row.mime)
      .header('cache-control', 'private, max-age=31536000, immutable')
      .header('x-content-type-options', 'nosniff')
      .header('content-disposition', 'inline')
      .send(row.logo);
  });

  app.patch('/api/buckets/:id/total-visibility', { preHandler: requireAuth }, async (request, reply) => {
    const bucketId = id.parse((request.params as { id: string }).id);
    const input = totalVisibility.parse(request.body);
    const result = await pool.query(
      `UPDATE buckets SET include_in_total=$1, updated_at=now()
       WHERE id=$2 AND user_id=$3 AND archived_at IS NULL RETURNING id`,
      [input.includeInTotal, bucketId, request.userId],
    );
    return result.rowCount ? reply.code(204).send() : reply.code(404).send({ error: 'BUCKET_NOT_FOUND' });
  });

  // Vale anche per un bucket eliminato: in Andamento resta nei mesi in cui esisteva.
  app.patch('/api/buckets/:id/trends-visibility', { preHandler: requireAuth }, async (request, reply) => {
    const bucketId = id.parse((request.params as { id: string }).id);
    const { inTrends } = trendsVisibility.parse(request.body);
    const result = await pool.query('UPDATE buckets SET in_trends=$1, updated_at=now() WHERE id=$2 AND user_id=$3 RETURNING id', [inTrends, bucketId, request.userId]);
    return result.rowCount ? reply.code(204).send() : reply.code(404).send({ error: 'BUCKET_NOT_FOUND' });
  });

  app.delete('/api/buckets/:id', { preHandler: requireAuth }, async (request, reply) => {
    const bucketId = id.parse((request.params as { id: string }).id);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const bucket = await client.query<{ balanceCents: string; hasActivePlannedExpenses: boolean }>(
        `SELECT b.balance_cents::text AS "balanceCents",
                EXISTS(
                  SELECT 1 FROM planned_expenses p
                  WHERE p.user_id=b.user_id AND p.bucket_id=b.id AND p.archived_at IS NULL
                    AND (
                      EXISTS(
                        SELECT 1 FROM planned_expense_occurrences o
                        WHERE o.planned_expense_id=p.id AND o.user_id=p.user_id AND o.status='open'
                      )
                      OR (p.frequency='monthly' AND (
                        p.duration_months IS NULL
                        OR (p.start_month + (p.duration_months || ' months')::interval)::date
                           > date_trunc('month',now() AT TIME ZONE 'Europe/Rome')::date
                      ))
                      OR p.frequency IN ('bimonthly','quarterly','semiannual','annual')
                      OR (p.frequency='once' AND NOT EXISTS(
                        SELECT 1 FROM planned_expense_occurrences o
                        WHERE o.planned_expense_id=p.id AND o.user_id=p.user_id AND o.status='completed'
                      ))
                    )
                ) AS "hasActivePlannedExpenses"
         FROM buckets b
         WHERE b.id=$1 AND b.user_id=$2 AND b.archived_at IS NULL
         FOR UPDATE`,
        [bucketId, request.userId],
      );
      const current = bucket.rows[0];
      if (!current) {
        await client.query('ROLLBACK');
        return reply.code(404).send({ error: 'BUCKET_NOT_FOUND' });
      }
      if (BigInt(current.balanceCents) !== 0n) {
        await client.query('ROLLBACK');
        return reply.code(409).send({ error: 'BUCKET_MUST_BE_EMPTY' });
      }
      if (current.hasActivePlannedExpenses) {
        await client.query('ROLLBACK');
        return reply.code(409).send({ error: 'BUCKET_HAS_ACTIVE_PLANNED_EXPENSES' });
      }
      await client.query('UPDATE buckets SET archived_at=now(),updated_at=now() WHERE id=$1', [bucketId]);
      await client.query('COMMIT');
      return reply.code(204).send();
    } catch (error) {
      await client.query('ROLLBACK');
      return sendDomainError(reply, error);
    } finally {
      client.release();
    }
  });

  app.put('/api/buckets/order', { preHandler: requireAuth }, async (request, reply) => {
    const ids = z.object({ ids: z.array(id).min(1).max(500) }).parse(request.body).ids;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const owned = await client.query<{ id: string }>('SELECT id FROM buckets WHERE user_id=$1 AND archived_at IS NULL FOR UPDATE', [request.userId]);
      const ownedIds = owned.rows.map((row) => row.id);
      if (ownedIds.length !== ids.length || !ownedIds.every((value) => ids.includes(value))) throw new Error('INVALID_BUCKET_ORDER');
      for (const [index, bucketId] of ids.entries()) await client.query('UPDATE buckets SET sort_order=$1 WHERE id=$2', [index, bucketId]);
      await client.query('COMMIT');
      return reply.code(204).send();
    } catch (error) {
      await client.query('ROLLBACK');
      return sendDomainError(reply, error);
    } finally { client.release(); }
  });

  // "The balance is already right": answers the reminder without an operation.
  app.post('/api/buckets/:id/confirm-balance', { preHandler: requireAuth }, async (request, reply) => {
    const bucketId = id.parse((request.params as { id: string }).id);
    const result = await pool.query('UPDATE buckets SET balance_confirmed_at=now() WHERE id=$1 AND user_id=$2 AND archived_at IS NULL RETURNING id', [bucketId, request.userId]);
    return result.rowCount ? reply.code(204).send() : reply.code(404).send({ error: 'BUCKET_NOT_FOUND' });
  });

  app.post('/api/buckets/:id/adjust', { preHandler: requireAuth }, async (request, reply) => {
    const bucketId = id.parse((request.params as { id: string }).id);
    const input = adjustment.parse(request.body);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query<{ balance_cents: string }>('SELECT balance_cents::text FROM buckets WHERE id=$1 AND user_id=$2 AND archived_at IS NULL FOR UPDATE', [bucketId, request.userId]);
      if (!current.rows[0]) throw new Error('BUCKET_NOT_FOUND');
      const amount = BigInt(input.amountCents);
      const delta = input.mode === 'set' ? amount - BigInt(current.rows[0].balance_cents) : input.mode === 'add' ? amount : -amount;
      if (delta === 0n) throw new Error('AMOUNT_MUST_BE_POSITIVE');
      const operationId = await recordOperation(client, request.userId, 'adjustment', [{ bucketId, amountCents: delta.toString() }], input.note, input.idempotencyKey, input.countsAs);
      await client.query('UPDATE buckets SET balance_confirmed_at=now() WHERE id=$1', [bucketId]);
      // Setting the balance corrects what was paid in, it is not a new payment:
      // the latest market value must stay as it was read.
      if (input.mode === 'set') {
        await client.query(
          `UPDATE bucket_valuations SET balance_cents=GREATEST(balance_cents+$3::bigint,0)
           WHERE bucket_id=$1 AND user_id=$2 AND valued_on=(SELECT MAX(valued_on) FROM bucket_valuations WHERE bucket_id=$1)`,
          [bucketId, request.userId, delta.toString()],
        );
        await revalueHoldings(client, bucketId);
      }
      await client.query('COMMIT');
      return reply.code(201).send({ operationId });
    } catch (error: any) {
      await client.query('ROLLBACK');
      if (error?.code === '23505') return reply.code(200).send({ duplicate: true });
      return sendDomainError(reply, error);
    } finally { client.release(); }
  });
}
