import type { BucketType } from '../bucketTypes.js';
import type { ReadDb } from './db.js';

export type TrendBucket = {
  id: string;
  name: string;
  type: BucketType;
  color: string;
  includeInTotal: boolean;
  institution: string | null;
  balanceCents: string;
};
export type TrendMonth = { month: string; buckets: TrendBucket[]; totalCents: string };

/** The balance of every bucket at the end of each month, for up to the last 36 months. */
export async function readTrends(db: ReadDb, userId: string): Promise<TrendMonth[]> {
  const result = await db.query<{ month: string; buckets: TrendBucket[] }>(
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
    [userId],
  );
  return result.rows.map((row) => ({
    month: row.month,
    buckets: row.buckets,
    totalCents: row.buckets.filter((bucket) => bucket.includeInTotal).reduce((sum, bucket) => sum + BigInt(bucket.balanceCents), 0n).toString(),
  }));
}
