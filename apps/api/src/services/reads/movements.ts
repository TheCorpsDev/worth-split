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

/** Text found in the note of a movement or in the name of one of its buckets, whatever the case. */
export function movementTextFilter(text: string, bind: Bind): string {
  const needle = bind(text);
  return `(position(lower(${needle}) in lower(COALESCE(o.note,''))) > 0 OR EXISTS (
        SELECT 1 FROM operation_entries x JOIN buckets xb ON xb.id=x.bucket_id
        WHERE x.operation_id=o.id AND position(lower(${needle}) in lower(xb.name)) > 0))`;
}

/**
 * What a movement was for. The history stores planned payments, their
 * corrections and their cancellations as adjustments: they are told apart by the
 * payment they belong to, which goes away if the expense is deleted for good.
 */
export const MOVEMENT_PURPOSES = ['planned_payment', 'manual_adjustment', 'transfer', 'distribution', 'rebalance'] as const;
export type MovementPurpose = (typeof MOVEMENT_PURPOSES)[number];
const purposeColumn = `CASE WHEN EXISTS (SELECT 1 FROM planned_expense_payments pp WHERE pp.operation_id=o.id) THEN 'planned_payment'
         WHEN o.kind='adjustment' THEN 'manual_adjustment' ELSE o.kind::text END`;

export type MovementSearch = {
  bucketId?: string | undefined; purpose?: MovementPurpose | undefined; text?: string | undefined;
  /** Italian calendar days, both included. */
  from?: string | undefined; to?: string | undefined;
};
export type FoundMovement = {
  id: string; at: string; purpose: MovementPurpose; note: string | null; plannedExpense: string | null;
  entries: { bucketName: string; amountCents: string; balanceAfterCents: string }[];
};
/** `addedCents` and `removedCents` are both positive, and only of the bucket searched for, if any. */
export type MovementTotals = { purpose: MovementPurpose; count: number; addedCents: string; removedCents: string };

function searchFilters(search: MovementSearch, bind: Bind): string {
  const filters: string[] = [];
  if (search.from) filters.push(`o.occurred_at >= (${bind(search.from)}::date)::timestamp AT TIME ZONE 'Europe/Rome'`);
  if (search.to) filters.push(`o.occurred_at < (${bind(search.to)}::date + 1)::timestamp AT TIME ZONE 'Europe/Rome'`);
  if (search.bucketId) filters.push(`EXISTS (SELECT 1 FROM operation_entries x WHERE x.operation_id=o.id AND x.bucket_id=${bind(search.bucketId)}::uuid)`);
  if (search.text) filters.push(movementTextFilter(search.text, bind));
  if (search.purpose) filters.push(`(${purposeColumn})=${bind(search.purpose)}`);
  return filters.map((filter) => `AND ${filter}`).join('\n         ');
}

/** The movements that match, newest first. */
export async function findMovements(db: ReadDb, userId: string, search: MovementSearch, page: { limit: number; offset: number }): Promise<{ movements: FoundMovement[]; hasMore: boolean }> {
  const values: unknown[] = [userId];
  const bind: Bind = (value) => `$${values.push(value)}`;
  const filters = searchFilters(search, bind);
  const text = `SELECT o.id,to_char(o.occurred_at AT TIME ZONE 'Europe/Rome','YYYY-MM-DD HH24:MI') AS at,${purposeColumn} AS purpose,o.note,
            (SELECT p.name FROM planned_expense_payments pp JOIN planned_expense_occurrences oc ON oc.id=pp.occurrence_id
               JOIN planned_expenses p ON p.id=oc.planned_expense_id WHERE pp.operation_id=o.id) AS "plannedExpense",
            (SELECT json_agg(json_build_object('bucketName',b.name,'amountCents',e.amount_cents::text,'balanceAfterCents',e.balance_after_cents::text) ORDER BY e.id)
               FROM operation_entries e JOIN buckets b ON b.id=e.bucket_id WHERE e.operation_id=o.id) AS entries
     FROM (
       SELECT o.* FROM operations o
       WHERE o.user_id=$1 AND EXISTS (SELECT 1 FROM operation_entries e0 WHERE e0.operation_id=o.id)
         ${filters}
       ORDER BY o.occurred_at DESC,o.id DESC LIMIT ${bind(page.limit + 1)}::int OFFSET ${bind(page.offset)}::int
     ) o ORDER BY o.occurred_at DESC,o.id DESC`;
  const rows = (await db.query<FoundMovement>(text, values)).rows;
  return { movements: rows.slice(0, page.limit), hasMore: rows.length > page.limit };
}

/** Totals of every movement that matches, not only of the page shown. */
export async function movementTotals(db: ReadDb, userId: string, search: MovementSearch): Promise<MovementTotals[]> {
  const values: unknown[] = [userId];
  const bind: Bind = (value) => `$${values.push(value)}`;
  const filters = searchFilters(search, bind);
  const onlyBucket = search.bucketId ? `AND e.bucket_id=${bind(search.bucketId)}::uuid` : '';
  const text = `SELECT o.purpose,COUNT(DISTINCT o.id)::int AS count,
            COALESCE(SUM(e.amount_cents) FILTER (WHERE e.amount_cents>0),0)::text AS "addedCents",
            COALESCE(-SUM(e.amount_cents) FILTER (WHERE e.amount_cents<0),0)::text AS "removedCents"
     FROM (
       SELECT o.id,${purposeColumn} AS purpose FROM operations o
       WHERE o.user_id=$1
         ${filters}
     ) o JOIN operation_entries e ON e.operation_id=o.id ${onlyBucket}
     GROUP BY o.purpose`;
  return (await db.query<MovementTotals>(text, values)).rows;
}

/** Every bucket the history can mention, archived ones included. */
export async function readBucketNames(db: ReadDb, userId: string): Promise<{ id: string; name: string; archived: boolean }[]> {
  return (await db.query<{ id: string; name: string; archived: boolean }>(
    'SELECT id,name,archived_at IS NOT NULL AS archived FROM buckets WHERE user_id=$1 ORDER BY archived_at NULLS FIRST,sort_order,id', [userId],
  )).rows;
}
