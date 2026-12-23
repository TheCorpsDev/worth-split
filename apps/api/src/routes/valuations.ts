import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { pool } from '../db/pool.js';
import { centsSchema, daySchema } from '../http/validation.js';

const bucketParams = z.object({ id: z.string().uuid() });
const dayParams = bucketParams.extend({ day: daySchema });
const valuationInput = z.object({ valueCents: centsSchema });

/** The most recent days returned: more than three years of daily values. */
const HISTORY_LIMIT = 1200;

/** Latest valuation of bucket `b` as JSON, or null; `investedCents` is the money put into its securities, null when the value is typed by hand. A bucket
 * that follows prices has no value until it has a security. */
export const marketValueColumnB = `(
  SELECT json_build_object('valueCents',v.value_cents::text,'balanceCents',v.balance_cents::text,'valuedOn',to_char(v.valued_on,'YYYY-MM-DD'),
    'investedCents',CASE WHEN b.value_tracking='automatic' THEN (SELECT SUM(h.cost_cents)::text FROM bucket_holdings h WHERE h.bucket_id=b.id) END)
  FROM bucket_valuations v WHERE v.bucket_id=b.id
    AND (b.value_tracking='manual' OR (b.value_tracking='automatic' AND EXISTS(SELECT 1 FROM bucket_holdings h WHERE h.bucket_id=b.id)))
  ORDER BY v.valued_on DESC LIMIT 1
) AS "marketValue"`;

// The market value of a bucket sits beside its balance (the money paid in) and
// never touches balances, totals or the ledger.
export function registerValuationRoutes(app: FastifyInstance): void {
  app.get('/api/buckets/:id/valuations', { preHandler: requireAuth }, async (request) => {
    const { id } = bucketParams.parse(request.params);
    const result = await pool.query(
      `SELECT to_char(v.valued_on,'YYYY-MM-DD') AS "valuedOn", v.value_cents::text AS "valueCents", v.balance_cents::text AS "balanceCents"
       FROM bucket_valuations v JOIN buckets b ON b.id=v.bucket_id
       WHERE v.bucket_id=$1 AND b.user_id=$2 AND b.archived_at IS NULL
       ORDER BY v.valued_on DESC LIMIT $3`,
      [id, request.userId, HISTORY_LIMIT],
    );
    return { valuations: result.rows };
  });

  // Today's value: writing it again on the same day corrects it. It also answers
  // the bucket's update reminder, in the same statement.
  app.put('/api/buckets/:id/valuation', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = bucketParams.parse(request.params);
    const input = valuationInput.parse(request.body);
    const automatic = await pool.query("SELECT 1 FROM buckets WHERE id=$1 AND user_id=$2 AND value_tracking='automatic'", [id, request.userId]);
    if (automatic.rows.length) return reply.code(409).send({ error: 'VALUE_IS_AUTOMATIC' });
    const result = await pool.query(
      `WITH valued AS (
         UPDATE buckets SET balance_confirmed_at=now(),value_tracking='manual' WHERE id=$1 AND user_id=$2 AND archived_at IS NULL
         RETURNING id,user_id,balance_cents
       )
       INSERT INTO bucket_valuations(bucket_id,user_id,valued_on,value_cents,balance_cents)
       SELECT id,user_id,CURRENT_DATE,$3::bigint,balance_cents FROM valued
       ON CONFLICT (bucket_id,valued_on) DO UPDATE SET value_cents=EXCLUDED.value_cents,balance_cents=EXCLUDED.balance_cents,valued_at=now()`,
      [id, request.userId, input.valueCents],
    );
    return result.rowCount ? reply.code(204).send() : reply.code(404).send({ error: 'BUCKET_NOT_FOUND' });
  });

  // Stops following the market value of a bucket: securities, their history and values go, the balance stays.
  app.delete('/api/buckets/:id/valuations', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = bucketParams.parse(request.params);
    const result = await pool.query(
      `WITH holdings AS (DELETE FROM bucket_holdings WHERE bucket_id=$1 AND user_id=$2 RETURNING 1),
            movements AS (DELETE FROM holding_movements WHERE bucket_id=$1 AND user_id=$2 RETURNING 1),
            valuations AS (DELETE FROM bucket_valuations WHERE bucket_id=$1 AND user_id=$2 RETURNING 1)
       UPDATE buckets SET value_tracking=NULL WHERE id=$1 AND user_id=$2 AND archived_at IS NULL RETURNING id`,
      [id, request.userId],
    );
    return result.rowCount ? reply.code(204).send() : reply.code(404).send({ error: 'BUCKET_NOT_FOUND' });
  });

  app.delete('/api/buckets/:id/valuations/:day', { preHandler: requireAuth }, async (request, reply) => {
    const { id, day } = dayParams.parse(request.params);
    const result = await pool.query('DELETE FROM bucket_valuations WHERE bucket_id=$1 AND user_id=$2 AND valued_on=$3::date', [id, request.userId, day]);
    return result.rowCount ? reply.code(204).send() : reply.code(404).send({ error: 'VALUATION_NOT_FOUND' });
  });
}
