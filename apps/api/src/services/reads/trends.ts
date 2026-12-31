import type { BucketType } from '../bucketTypes.js';
import type { ReadDb } from './db.js';

export type TrendBucket = {
  id: string;
  name: string;
  type: BucketType;
  color: string;
  includeInTotal: boolean;
  /** Se conta in Andamento: una scelta a parte da quella del totale. */
  inTrends: boolean;
  institution: string | null;
  /** Eliminato dopo: compare solo nei mesi in cui esisteva ancora. */
  archived: boolean;
  balanceCents: string;
};
export type TrendMonth = { month: string; buckets: TrendBucket[]; totalCents: string };

/** Dieci anni più il mese prima: la variazione sull'intero periodo ha bisogno del punto di partenza. */
export const TREND_MONTHS = 121;
export const oldestTrendMonth = `date_trunc('month', now()) - interval '${TREND_MONTHS - 1} months'`;

/**
 * Il saldo di ogni bucket a fine mese. Un bucket eliminato resta nei mesi prima
 * dell'eliminazione, altrimenti il passato perderebbe i soldi che conteneva.
 */
export async function readTrends(db: ReadDb, userId: string): Promise<TrendMonth[]> {
  const result = await db.query<{ month: string; buckets: TrendBucket[] }>(
    // The balance at the end of a month is today's balance minus what moved
    // after it. Movements are summed once per bucket and month, and only for
    // the months returned; the running sum then walks each bucket once, from
    // the latest month back, so the cost does not grow with months x months.
    `WITH first_month AS (
       SELECT date_trunc('month', MIN(occurred_at)) AS value FROM operations WHERE user_id=$1
     ), months AS (
       SELECT generate_series(
         GREATEST((SELECT value FROM first_month), ${oldestTrendMonth}),
         date_trunc('month', now()), interval '1 month'
       ) AS month_start
     ), monthly_changes AS MATERIALIZED (
       SELECT e.bucket_id, date_trunc('month', o.occurred_at) AS change_month, SUM(e.amount_cents) AS change_cents
       FROM operations o JOIN operation_entries e ON e.operation_id=o.id
       WHERE o.user_id=$1 AND o.occurred_at >= (SELECT MIN(month_start) FROM months) + interval '1 month'
       GROUP BY e.bucket_id, date_trunc('month', o.occurred_at)
     ), balances AS (
       SELECT months.month_start, b.id, b.name, b.type, b.color, b.include_in_total, b.in_trends, b.institution, b.archived_at, b.sort_order,
              b.balance_cents - COALESCE(SUM(c.change_cents) OVER (
                PARTITION BY b.id ORDER BY months.month_start DESC ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
              ), 0) AS balance_cents
       FROM months JOIN buckets b ON b.user_id=$1
         AND b.created_at < months.month_start + interval '1 month'
       LEFT JOIN monthly_changes c ON c.bucket_id=b.id AND c.change_month=months.month_start
     )
     SELECT to_char(months.month_start, 'YYYY-MM') AS month,
            COALESCE(json_agg(json_build_object(
              'id', b.id, 'name', b.name, 'type', b.type, 'color', b.color,
              'includeInTotal', b.include_in_total, 'inTrends', b.in_trends, 'institution', b.institution,
              'archived', b.archived_at IS NOT NULL, 'balanceCents', b.balance_cents::text
            ) ORDER BY b.sort_order, b.id) FILTER (WHERE b.id IS NOT NULL), '[]') AS buckets
     FROM months LEFT JOIN balances b ON b.month_start=months.month_start
       AND (b.archived_at IS NULL OR b.archived_at >= months.month_start + interval '1 month')
     GROUP BY months.month_start ORDER BY months.month_start`,
    [userId],
  );
  return result.rows.map((row) => ({
    month: row.month,
    buckets: row.buckets,
    totalCents: row.buckets.filter((bucket) => bucket.includeInTotal).reduce((sum, bucket) => sum + BigInt(bucket.balanceCents), 0n).toString(),
  }));
}
