import type { ReadDb } from './db.js';

/** Adds a value to the bound parameters and returns its placeholder. */
export type Bind = (value: unknown) => string;

export type MovementEntry = {
  bucketId: string;
  bucketName: string;
  bucketIcon: string;
  bucketType: string;
  amountCents: string;
  balanceAfterCents: string;
};
export type MovementKind = 'transfer' | 'distribution' | 'adjustment' | 'rebalance';
export type Movement = { id: string; kind: MovementKind; note: string | null; occurredAt: Date; entries: MovementEntry[] };
export type MovementPage = { bucketId?: string | undefined; year?: number | undefined; month?: number | undefined; limit: number; offset: number };

/**
 * Year/month filters on `occurred_at` in the Europe/Rome calendar. With both
 * (or only the year) they are plain ranges, so the (user, date) index can be
 * used; a month alone, across every year, has no range and keeps the
 * extraction. Month ends are built from the next month's first day, not by
 * adding an interval, so daylight saving changes cannot move the boundary.
 */
export function periodFilters(year: number | undefined, month: number | undefined, bind: Bind): string[] {
  const start = (y: string, m: string) => `make_timestamptz(${y}::int, ${m}::int, 1, 0, 0, 0, 'Europe/Rome')`;
  if (year !== undefined && month !== undefined) {
    const [nextYear, nextMonth] = month === 12 ? [year + 1, 1] : [year, month + 1];
    return [`o.occurred_at >= ${start(bind(year), bind(month))} AND o.occurred_at < ${start(bind(nextYear), bind(nextMonth))}`];
  }
  if (year !== undefined) return [`o.occurred_at >= ${start(bind(year), bind(1))} AND o.occurred_at < ${start(bind(year + 1), bind(1))}`];
  if (month !== undefined) return [`EXTRACT(MONTH FROM o.occurred_at AT TIME ZONE 'Europe/Rome') = ${bind(month)}::int`];
  return [];
}

/** One page of the history, newest first. */
export async function listMovements(db: ReadDb, userId: string, query: MovementPage): Promise<{ operations: Movement[]; hasMore: boolean }> {
  // Only fixed fragments are added to the SQL text; every value is bound.
  const values: unknown[] = [userId];
  const bind: Bind = (value) => `$${values.push(value)}`;
  const filters = periodFilters(query.year, query.month, bind);
  if (query.bucketId) filters.push(`EXISTS (SELECT 1 FROM operation_entries x WHERE x.operation_id=o.id AND x.bucket_id=${bind(query.bucketId)}::uuid)`);
  const limit = bind(query.limit + 1);
  const offset = bind(query.offset);
  // The page is cut from the (user, date) index first and only its few
  // operations get their entries, so the cost follows the page size and
  // not the whole history.
  const result = await db.query<Movement>(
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
  );
  return { operations: result.rows.slice(0, query.limit), hasMore: result.rows.length > query.limit };
}

/** The years with at least one movement, latest first. */
export async function movementYears(db: ReadDb, userId: string): Promise<number[]> {
  // First and last year come straight from the index; only the years in
  // between are probed, instead of reading every operation.
  const years = await db.query<{ year: number }>(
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
     ORDER BY y DESC`, [userId],
  );
  return years.rows.map((row) => row.year);
}
