import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { csvTexts, noteTexts } from '../i18n/records.js';
import { pool } from '../db/pool.js';
import { romeDate } from '../services/plannedDueReminders.js';
import { rebalanceEntries, recordOperation, transferEntries, validateDistribution } from '../services/ledger.js';
import { sendDomainError } from '../http/errors.js';
import { centsSchema } from '../http/validation.js';
import { movementsCsv, type MovementRow } from '../services/csvExport.js';
import { readDashboard } from '../services/reads/dashboard.js';
import { listMovements, movementYears, periodFilters } from '../services/reads/movements.js';
import { readTrends } from '../services/reads/trends.js';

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
    const [page, availableYears] = await Promise.all([listMovements(pool, request.userId, query), movementYears(pool, request.userId)]);
    return { ...page, availableYears };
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
  app.get('/api/trends', { preHandler: requireAuth }, async (request) => ({ months: await readTrends(pool, request.userId) }));
  app.get('/api/dashboard', { preHandler: requireAuth }, (request) => readDashboard(pool, request.userId, romeDate(new Date())));
}
