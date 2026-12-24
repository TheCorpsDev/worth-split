import type { Pool, PoolClient } from 'pg';
import { fetchQuote, findInstrument, type Instrument } from './marketPrices.js';

/** How a bucket follows its market value; null means it does not. */
export const VALUE_TRACKING = ['manual', 'automatic'] as const;
/** What can happen to the securities of a bucket, as written in their history. */
export const HOLDING_MOVEMENTS = ['added', 'purchase', 'cashback', 'edited', 'removed'] as const;
export type HoldingMovementKind = (typeof HOLDING_MOVEMENTS)[number];

/** Securities one bucket can hold, added from the app or imported from a backup. */
export const MAX_HOLDINGS = 50;

type Db = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>;

/** Kept inside the 15 digits every amount is limited to, or the value could not be imported back from a backup. */
const MAX_CENTS = '999999999999999';

/**
 * Writes today's market value of the buckets with securities (all of them, or
 * one): each security at its latest price, plus the money paid in and not yet
 * invested. A bucket with a security still without a price keeps its last value.
 */
export async function revalueHoldings(db: Db, bucketId: string | null = null): Promise<void> {
  await db.query(
    `INSERT INTO bucket_valuations(bucket_id,user_id,valued_on,value_cents,balance_cents)
     SELECT b.id,b.user_id,CURRENT_DATE,
            LEAST(SUM(ROUND(h.quantity*p.price_eur*100))+GREATEST(b.balance_cents-SUM(h.cost_cents),0),$2::numeric)::bigint,b.balance_cents
     FROM buckets b JOIN bucket_holdings h ON h.bucket_id=b.id LEFT JOIN instrument_prices p ON p.isin=h.isin
     WHERE b.archived_at IS NULL AND b.value_tracking='automatic' AND ($1::uuid IS NULL OR b.id=$1)
     GROUP BY b.id HAVING COUNT(*)=COUNT(p.isin)
     ON CONFLICT (bucket_id,valued_on) DO UPDATE SET value_cents=EXCLUDED.value_cents,balance_cents=EXCLUDED.balance_cents,valued_at=now()`,
    [bucketId, MAX_CENTS],
  );
}

async function storePrice(db: Db, instrument: Instrument): Promise<void> {
  await db.query(
    `INSERT INTO instrument_prices(isin,symbol,name,price_eur,priced_at) VALUES($1,$2,$3,$4::numeric,$5)
     ON CONFLICT (isin) DO UPDATE SET symbol=COALESCE(EXCLUDED.symbol,instrument_prices.symbol),name=COALESCE(EXCLUDED.name,instrument_prices.name),
       -- The fallback source can be behind the first one: an older price never replaces a newer one.
       price_eur=CASE WHEN EXCLUDED.priced_at>=instrument_prices.priced_at THEN EXCLUDED.price_eur ELSE instrument_prices.price_eur END,
       priced_at=GREATEST(EXCLUDED.priced_at,instrument_prices.priced_at),checked_at=now()`,
    [instrument.isin, instrument.symbol, instrument.name, instrument.priceEur, instrument.pricedAt],
  );
}

export type KnownInstrument = { isin: string; name: string | null; priceEur: string; pricedAt: Date };

/** The security with a price checked in the last 15 minutes, asking the sources only when needed. */
export async function resolveInstrument(db: Db, isin: string, find = findInstrument): Promise<KnownInstrument | null> {
  const read = async (fresh: boolean) => (await db.query<KnownInstrument>(
    `SELECT isin,name,trim_scale(price_eur)::text AS "priceEur",priced_at AS "pricedAt" FROM instrument_prices
     WHERE isin=$1 AND (NOT $2::boolean OR (name IS NOT NULL AND checked_at>now()-interval '15 minutes'))`,
    [isin, fresh],
  )).rows[0] ?? null;
  const known = await read(true);
  if (known) return known;
  const found = await find(isin);
  if (found) await storePrice(db, found);
  return read(false);
}

/** Titoli senza prezzo cercati a ogni giro, e durata oltre la quale il giro si ferma: il resto tocca al prossimo. */
const MAX_LOOKUPS = 20;
const MAX_RUN_MS = 10 * 60_000;

/** Refreshes the prices of every security somebody holds, then the value of their buckets. */
export async function refreshPrices(db: Db, sources = { fetchQuote, findInstrument }, now = Date.now): Promise<{ updated: number; failed: number }> {
  // Securities looked up and never added.
  await db.query(`DELETE FROM instrument_prices p WHERE checked_at<now()-interval '1 day' AND NOT EXISTS(SELECT 1 FROM bucket_holdings h WHERE h.isin=p.isin)`);
  // Gli account vanno a turno, un titolo ciascuno: chi ne ha molti non fa
  // aspettare gli altri. L'ordine casuale evita che quelli introvabili, sempre
  // gli stessi, occupino ogni volta i posti di quelli da cercare.
  const held = await db.query<{ isin: string; symbol: string | null; known: boolean }>(
    `SELECT isin,symbol,known FROM (
       SELECT h.isin,p.symbol,p.isin IS NOT NULL AS known,
              row_number() OVER (PARTITION BY h.user_id,p.isin IS NULL ORDER BY p.checked_at,random()) AS turn
       FROM (SELECT DISTINCT h.user_id,h.isin FROM bucket_holdings h JOIN buckets b ON b.id=h.bucket_id WHERE b.archived_at IS NULL AND b.value_tracking='automatic') h
       LEFT JOIN instrument_prices p ON p.isin=h.isin
     ) turns GROUP BY isin,symbol,known ORDER BY MIN(turn),known DESC,random()`,
  );
  const startedAt = now();
  let updated = 0;
  let attempted = 0;
  let lookups = 0;
  // One at a time: a handful of requests every quarter of an hour is all the sources are asked for.
  for (const { isin, symbol, known } of held.rows) {
    if (now() - startedAt > MAX_RUN_MS) break;
    if (!known && lookups >= MAX_LOOKUPS) continue;
    if (!known) lookups += 1;
    attempted += 1;
    const quote = known ? await sources.fetchQuote(isin, symbol) : null;
    const instrument = quote ? { isin, symbol, name: null, ...quote } : await sources.findInstrument(isin);
    if (!instrument) continue;
    await storePrice(db, instrument);
    updated += 1;
  }
  if (updated) await revalueHoldings(db);
  return { updated, failed: attempted - updated };
}
