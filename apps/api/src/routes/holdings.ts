import type { FastifyInstance } from 'fastify';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { pool } from '../db/pool.js';
import { centsSchema, positiveCentsSchema, quantitySchema } from '../http/validation.js';
import { type HoldingMovementKind, resolveInstrument, revalueHoldings } from '../services/holdings.js';
import { instrumentLogo, LOGO_THEMES } from '../services/instrumentLogos.js';
import { isinSchema } from '../services/isin.js';

/** Un'immagine pubblica, non un dato dell'utente: è l'unica risposta che il browser può conservare. */
export const INSTRUMENT_LOGO_PATH = '/api/instruments/:isin/logo';
const MAX_HOLDINGS = 50;
const bucketParams = z.object({ id: z.string().uuid() });
const holdingParams = bucketParams.extend({ holdingId: z.string().uuid() });
// Either the exact number of shares, or what they are worth now when it is not at hand.
const amounts = { quantity: quantitySchema.optional(), valueCents: positiveCentsSchema.optional(), costCents: centsSchema, name: z.string().trim().min(1).max(80) };
const oneSize = (input: { quantity?: string | undefined; valueCents?: string | undefined }) => (input.quantity === undefined) !== (input.valueCents === undefined);
const holdingInput = z.object({ isin: isinSchema, ...amounts }).refine(oneSize, 'Send either quantity or valueCents');
const holdingPatch = z.object(amounts).refine(oneSize, 'Send either quantity or valueCents');
const purchaseInput = z.object({
  // costCents is what the client saw: a repeated or outdated request changes nothing.
  items: z.array(z.object({ holdingId: z.string().uuid(), amountCents: positiveCentsSchema, costCents: centsSchema })).min(1).max(MAX_HOLDINGS),
});
// cashbackCents is, again, the total the client saw.
const cashbackInput = z.object({ amountCents: positiveCentsSchema, cashbackCents: centsSchema });
const logoQuery = z.object({ theme: z.enum(LOGO_THEMES) });
const movementsQuery = z.object({ isin: isinSchema.optional(), limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(1_000_000).default(0) });

class HoldingError extends Error { constructor(readonly code: string, readonly status: number) { super(code); } }

/**
 * Runs a change on one bucket of the user, then brings its market value up to date in the
 * same transaction. A first security turns on the automatic value; a bucket followed by hand keeps its own.
 * Whatever the change did to the securities is written in their history, line by line.
 */
async function changeBucket(userId: string, bucketId: string, kind: HoldingMovementKind, change: (client: PoolClient) => Promise<void>): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const bucket = await client.query<{ tracking: string | null }>('SELECT value_tracking AS tracking FROM buckets WHERE id=$1 AND user_id=$2 AND archived_at IS NULL FOR UPDATE', [bucketId, userId]);
    if (!bucket.rows.length) throw new HoldingError('BUCKET_NOT_FOUND', 404);
    if (bucket.rows[0]!.tracking === 'manual') throw new HoldingError('VALUE_IS_MANUAL', 409);
    // As text: the exact quantities would not survive as JavaScript numbers.
    const before = await client.query<{ held: string }>("SELECT COALESCE(jsonb_agg(to_jsonb(h)),'[]')::text AS held FROM bucket_holdings h WHERE h.bucket_id=$1", [bucketId]);
    await change(client);
    await client.query(
      `INSERT INTO holding_movements(bucket_id,user_id,kind,isin,name,quantity,amount_cents,price_eur)
       SELECT $1,$2,$3,isin,COALESCE(a.name,b.name),d.quantity,d.amount,p.price_eur
       FROM (SELECT * FROM bucket_holdings WHERE bucket_id=$1) a
       FULL JOIN jsonb_populate_recordset(NULL::bucket_holdings,$4::jsonb) b USING(isin)
       LEFT JOIN instrument_prices p USING(isin)
       CROSS JOIN LATERAL (SELECT COALESCE(a.quantity,0)-COALESCE(b.quantity,0) AS quantity,
         CASE WHEN $3='cashback' THEN COALESCE(a.cashback_cents,0)-COALESCE(b.cashback_cents,0) ELSE COALESCE(a.cost_cents,0)-COALESCE(b.cost_cents,0) END AS amount) d
       WHERE d.quantity<>0 OR d.amount<>0`,
      [bucketId, userId, kind, before.rows[0]!.held],
    );
    await client.query("UPDATE buckets SET value_tracking='automatic' WHERE id=$1 AND value_tracking IS NULL", [bucketId]);
    await revalueHoldings(client, bucketId);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export function registerHoldingRoutes(app: FastifyInstance): void {
  const send = async (reply: { code(status: number): { send(body?: unknown): unknown } }, work: Promise<void>) => {
    try { await work; return reply.code(204).send(); }
    catch (error) {
      if (error instanceof HoldingError) return reply.code(error.status).send({ error: error.code });
      throw error;
    }
  };

  app.get('/api/instruments/:isin', { preHandler: requireAuth, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const isin = isinSchema.parse((request.params as { isin: string }).isin);
    return await resolveInstrument(pool, isin) ?? reply.code(404).send({ error: 'INSTRUMENT_NOT_FOUND' });
  });

  // Scarica il logo la prima volta che serve: anche i titoli aggiunti prima, o importati, lo trovano da soli.
  app.get(INSTRUMENT_LOGO_PATH, { preHandler: requireAuth, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (request, reply) => {
    const isin = isinSchema.parse((request.params as { isin: string }).isin);
    const { theme } = logoQuery.parse(request.query);
    const svg = await instrumentLogo(pool, isin, theme);
    if (!svg) return reply.code(404).send({ error: 'INSTRUMENT_LOGO_NOT_FOUND' });
    return reply
      .header('content-type', 'image/svg+xml')
      .header('cache-control', 'private, max-age=2592000')
      .header('x-content-type-options', 'nosniff')
      // Aperto da solo, fuori da un'immagine, il disegno non può eseguire né caricare nulla.
      .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
      .send(svg);
  });

  app.get('/api/buckets/:id/holdings', { preHandler: requireAuth }, async (request) => {
    const { id } = bucketParams.parse(request.params);
    const result = await pool.query(
      `SELECT h.id,h.isin,h.name,trim_scale(h.quantity)::text AS quantity,h.cost_cents::text AS "costCents",
              h.last_purchase_cents::text AS "lastPurchaseCents",h.cashback_cents::text AS "cashbackCents",
              ROUND(h.quantity*p.price_eur*100)::text AS "valueCents",trim_scale(p.price_eur)::text AS "priceEur",p.priced_at AS "pricedAt"
       FROM bucket_holdings h JOIN buckets b ON b.id=h.bucket_id LEFT JOIN instrument_prices p ON p.isin=h.isin
       WHERE h.bucket_id=$1 AND b.user_id=$2 AND b.archived_at IS NULL
       ORDER BY ROUND(h.quantity*p.price_eur*100) DESC NULLS LAST,h.created_at,h.id`,
      [id, request.userId],
    );
    return { holdings: result.rows };
  });

  // Every line of the history, newest first, also for one security alone. Those taken out still appear.
  app.get('/api/buckets/:id/holdings/movements', { preHandler: requireAuth }, async (request) => {
    const { id } = bucketParams.parse(request.params);
    const query = movementsQuery.parse(request.query);
    const [movements, securities] = await Promise.all([
      pool.query(
        `SELECT m.id,m.kind,m.isin,COALESCE(h.name,m.name) AS name,trim_scale(m.quantity)::text AS quantity,m.amount_cents::text AS "amountCents",
                trim_scale(m.price_eur)::text AS "priceEur",m.created_at AS "createdAt"
         FROM holding_movements m JOIN buckets b ON b.id=m.bucket_id LEFT JOIN bucket_holdings h ON h.bucket_id=m.bucket_id AND h.isin=m.isin
         WHERE m.bucket_id=$1 AND b.user_id=$2 AND b.archived_at IS NULL AND ($3::text IS NULL OR m.isin=$3)
         ORDER BY m.created_at DESC,abs(m.amount_cents) DESC,m.id LIMIT $4::int OFFSET $5::int`,
        [id, request.userId, query.isin ?? null, query.limit + 1, query.offset],
      ),
      pool.query(
        `SELECT DISTINCT ON (m.isin) m.isin,COALESCE(h.name,m.name) AS name
         FROM holding_movements m JOIN buckets b ON b.id=m.bucket_id LEFT JOIN bucket_holdings h ON h.bucket_id=m.bucket_id AND h.isin=m.isin
         WHERE m.bucket_id=$1 AND b.user_id=$2 AND b.archived_at IS NULL ORDER BY m.isin,m.created_at DESC`,
        [id, request.userId],
      ),
    ]);
    return { movements: movements.rows.slice(0, query.limit), hasMore: movements.rows.length > query.limit, securities: securities.rows };
  });

  app.post('/api/buckets/:id/holdings', { preHandler: requireAuth, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { id } = bucketParams.parse(request.params);
    const input = holdingInput.parse(request.body);
    // Asked before the transaction, so a slow source never holds a lock.
    const instrument = await resolveInstrument(pool, input.isin);
    if (!instrument) return reply.code(404).send({ error: 'INSTRUMENT_NOT_FOUND' });
    return send(reply, changeBucket(request.userId, id, 'added', async (client) => {
      const count = await client.query<{ n: number; same: boolean }>('SELECT COUNT(*)::int AS n,COALESCE(bool_or(isin=$2),false) AS same FROM bucket_holdings WHERE bucket_id=$1', [id, input.isin]);
      if (count.rows[0]!.same) throw new HoldingError('HOLDING_EXISTS', 409);
      if (count.rows[0]!.n >= MAX_HOLDINGS) throw new HoldingError('TOO_MANY_HOLDINGS', 409);
      const saved = await client.query(
        `INSERT INTO bucket_holdings(bucket_id,user_id,isin,name,quantity,cost_cents)
         SELECT $1,$2,p.isin,$4,s.quantity,$7::bigint FROM instrument_prices p
         CROSS JOIN LATERAL (SELECT COALESCE($5::numeric,ROUND($6::numeric/100/p.price_eur,8)) AS quantity) s
         WHERE p.isin=$3 AND s.quantity>0`,
        [id, request.userId, input.isin, input.name, input.quantity ?? null, input.valueCents ?? null, input.costCents],
      );
      if (!saved.rowCount) throw new HoldingError('INVALID_QUANTITY', 400);
    }));
  });

  app.patch('/api/buckets/:id/holdings/:holdingId', { preHandler: requireAuth }, async (request, reply) => {
    const { id, holdingId } = holdingParams.parse(request.params);
    const input = holdingPatch.parse(request.body);
    return send(reply, changeBucket(request.userId, id, 'edited', async (client) => {
      const held = await client.query<{ priced: boolean }>('SELECT p.isin IS NOT NULL AS priced FROM bucket_holdings h LEFT JOIN instrument_prices p ON p.isin=h.isin WHERE h.id=$1 AND h.bucket_id=$2', [holdingId, id]);
      if (!held.rows.length) throw new HoldingError('HOLDING_NOT_FOUND', 404);
      if (input.valueCents && !held.rows[0]!.priced) throw new HoldingError('PRICE_UNAVAILABLE', 409);
      await client.query(
        `UPDATE bucket_holdings h SET name=$3,cost_cents=$6::bigint,
           quantity=COALESCE($4::numeric,(SELECT GREATEST(ROUND($5::numeric/100/p.price_eur,8),0.00000001) FROM instrument_prices p WHERE p.isin=h.isin))
         WHERE h.id=$1 AND h.bucket_id=$2`,
        [holdingId, id, input.name, input.quantity ?? null, input.valueCents ?? null, input.costCents],
      );
    }));
  });

  app.delete('/api/buckets/:id/holdings/:holdingId', { preHandler: requireAuth }, async (request, reply) => {
    const { id, holdingId } = holdingParams.parse(request.params);
    return send(reply, changeBucket(request.userId, id, 'removed', async (client) => {
      const result = await client.query('DELETE FROM bucket_holdings WHERE id=$1 AND bucket_id=$2', [holdingId, id]);
      if (!result.rowCount) throw new HoldingError('HOLDING_NOT_FOUND', 404);
    }));
  });

  // Money put into securities, at the latest price. The balance does not change:
  // it already counts what was paid in, whether invested or not.
  app.post('/api/buckets/:id/holdings/purchases', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = bucketParams.parse(request.params);
    const { items } = purchaseInput.parse(request.body);
    if (new Set(items.map((item) => item.holdingId)).size !== items.length) return reply.code(400).send({ error: 'INVALID_INPUT' });
    return send(reply, changeBucket(request.userId, id, 'purchase', async (client) => {
      const result = await client.query(
        `UPDATE bucket_holdings h SET quantity=h.quantity+ROUND(i.amount/100/p.price_eur,8),cost_cents=h.cost_cents+i.amount::bigint,last_purchase_cents=i.amount::bigint
         FROM unnest($2::uuid[],$3::numeric[],$4::bigint[]) AS i(id,amount,seen) , instrument_prices p
         WHERE h.id=i.id AND h.bucket_id=$1 AND h.cost_cents=i.seen AND p.isin=h.isin`,
        [id, items.map((item) => item.holdingId), items.map((item) => item.amountCents), items.map((item) => item.costCents)],
      );
      if (result.rowCount !== items.length) throw new HoldingError('HOLDING_CHANGED', 409);
      // This split can be repeated next time, securities left out included.
      await client.query('UPDATE bucket_holdings SET last_purchase_cents=NULL WHERE bucket_id=$1 AND NOT id=ANY($2::uuid[])', [id, items.map((item) => item.holdingId)]);
    }));
  });

  // Shares received as cashback: the value grows, the money paid in does not, so they count as a gain.
  app.post('/api/buckets/:id/holdings/:holdingId/cashback', { preHandler: requireAuth }, async (request, reply) => {
    const { id, holdingId } = holdingParams.parse(request.params);
    const input = cashbackInput.parse(request.body);
    return send(reply, changeBucket(request.userId, id, 'cashback', async (client) => {
      const result = await client.query(
        `UPDATE bucket_holdings h SET quantity=h.quantity+ROUND($3::numeric/100/p.price_eur,8),cashback_cents=h.cashback_cents+$3::bigint
         FROM instrument_prices p WHERE h.id=$1 AND h.bucket_id=$2 AND h.cashback_cents=$4::bigint AND p.isin=h.isin`,
        [holdingId, id, input.amountCents, input.cashbackCents],
      );
      if (!result.rowCount) throw new HoldingError('HOLDING_CHANGED', 409);
    }));
  });
}
