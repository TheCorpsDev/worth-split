import type { ReadDb } from './db.js';

export type InstitutionRow = {
  name: string;
  balanceCents: string;
  bucketCount: number;
  bucketIds: string[];
  /** The balance read at the institution; null when it was never checked. */
  actualBalanceCents: string | null;
  checkedAt: Date | null;
  differenceCents: string | null;
};

// Buckets grouped by institution, with the balance read at the institution
// compared to the sum of its buckets. Every active bucket counts, including
// those left out of the dashboard total: the money is at the institution
// anyway. The comparison is read-only and creates no operation. Sums stay
// in SQL (bigint) and travel as strings.
export async function readInstitutions(db: ReadDb, userId: string): Promise<InstitutionRow[]> {
  const result = await db.query<InstitutionRow>(
    `SELECT b.institution AS name,
            SUM(b.balance_cents)::text AS "balanceCents",
            COUNT(*)::int AS "bucketCount",
            array_agg(b.id ORDER BY b.sort_order, b.created_at) AS "bucketIds",
            c.actual_balance_cents::text AS "actualBalanceCents",
            c.checked_at AS "checkedAt",
            (c.actual_balance_cents - SUM(b.balance_cents))::text AS "differenceCents"
     FROM buckets b
     LEFT JOIN institution_checks c ON c.user_id=b.user_id AND c.institution=b.institution
     WHERE b.user_id=$1 AND b.archived_at IS NULL AND b.institution IS NOT NULL
     GROUP BY b.institution, c.actual_balance_cents, c.checked_at
     ORDER BY MIN(b.sort_order), b.institution`,
    [userId],
  );
  return result.rows;
}
