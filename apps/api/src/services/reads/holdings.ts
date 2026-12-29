import type { ReadDb } from './db.js';

export type HoldingRow = {
  id: string;
  isin: string;
  name: string;
  quantity: string;
  costCents: string;
  lastPurchaseCents: string | null;
  cashbackCents: string;
  /** Null, with the price, until a price is known. */
  valueCents: string | null;
  priceEur: string | null;
  pricedAt: Date | null;
};

/** The securities of one bucket at their latest price, the most valuable first. */
export async function readHoldings(db: ReadDb, userId: string, bucketId: string): Promise<HoldingRow[]> {
  const result = await db.query<HoldingRow>(
    `SELECT h.id,h.isin,h.name,trim_scale(h.quantity)::text AS quantity,h.cost_cents::text AS "costCents",
            h.last_purchase_cents::text AS "lastPurchaseCents",h.cashback_cents::text AS "cashbackCents",
            ROUND(h.quantity*p.price_eur*100)::text AS "valueCents",trim_scale(p.price_eur)::text AS "priceEur",p.priced_at AS "pricedAt"
     FROM bucket_holdings h JOIN buckets b ON b.id=h.bucket_id LEFT JOIN instrument_prices p ON p.isin=h.isin
     WHERE h.bucket_id=$1 AND b.user_id=$2 AND b.archived_at IS NULL
     ORDER BY ROUND(h.quantity*p.price_eur*100) DESC NULLS LAST,h.created_at,h.id`,
    [bucketId, userId],
  );
  return result.rows;
}
