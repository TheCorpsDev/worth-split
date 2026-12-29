import type { BucketType } from '../bucketTypes.js';
import { dueDateFor } from '../plannedSchedule.js';
import type { ReadDb } from './db.js';

type ActiveExpenseRow = {
  id: string;
  name: string;
  description: string | null;
  category: 'subscription' | 'installment' | 'one_time' | 'other';
  bucketId: string;
  bucketName: string;
  bucketIcon: string;
  bucketColor: string;
  bucketType: BucketType;
  amountCents: string;
  occurrenceAmountCents: string | null;
  occurrenceDueDate: string | null;
  amountMode: 'fixed' | 'estimated';
  frequency: 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'annual' | 'once';
  dueRule: 'month' | 'exact' | 'start' | 'mid' | 'end';
  dueDay: number | null;
  dueDate: string | null;
  startMonth: string;
  durationMonths: number | null;
  status: 'open' | 'completed';
  actualAmountCents: string;
  paymentCount: number;
  completedAt: string | null;
  includedInEstimatedTotal: boolean;
};

type EndedExpenseRow = Omit<ActiveExpenseRow, 'occurrenceAmountCents' | 'occurrenceDueDate' | 'status' | 'actualAmountCents' | 'paymentCount' | 'completedAt'> & {
  archivedAt: string | null;
  endedReason: 'archived' | 'expired';
};

export type ManagedExpenseRow = Omit<EndedExpenseRow, 'endedReason'>;

export function monthStart(month: string): string {
  return `${month}-01`;
}

export function endedExpense(row: EndedExpenseRow) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    bucketId: row.bucketId,
    bucketName: row.bucketName,
    bucketIcon: row.bucketIcon,
    bucketColor: row.bucketColor,
    bucketType: row.bucketType,
    amountCents: row.amountCents,
    configuredAmountCents: row.amountCents,
    amountMode: row.amountMode,
    frequency: row.frequency,
    dueRule: row.dueRule,
    dueDay: row.dueDay,
    dueDate: row.dueDate,
    startMonth: row.startMonth,
    durationMonths: row.durationMonths,
    archivedAt: row.archivedAt,
    endedReason: row.endedReason,
  };
}

/**
 * Plans `p` with nothing left to come. A plan only becomes expired after its
 * final scheduled month has passed; completing its final occurrence archives it
 * immediately instead. The app archives them before it reads: a read that cannot
 * write leaves them out with this same condition, so both show the same expenses.
 */
export const finishedPlan = `
  (p.frequency='once' AND (
    p.start_month < date_trunc('month',CURRENT_DATE)::date
    OR EXISTS(
      SELECT 1 FROM planned_expense_occurrences o
      WHERE o.planned_expense_id=p.id AND o.user_id=p.user_id AND o.status='completed'
    )
  ))
  OR (p.frequency='monthly' AND p.duration_months IS NOT NULL AND (
    (p.start_month + (p.duration_months || ' months')::interval)::date <= date_trunc('month',CURRENT_DATE)::date
    OR EXISTS(
      SELECT 1 FROM planned_expense_occurrences o
      WHERE o.planned_expense_id=p.id AND o.user_id=p.user_id
        AND o.period=(p.start_month + ((p.duration_months - 1) || ' months')::interval)::date
        AND o.status='completed'
    )
    OR (p.amount_mode='fixed' AND (
      SELECT COUNT(*) FROM planned_expense_occurrences o
      WHERE o.planned_expense_id=p.id AND o.user_id=p.user_id AND o.status='completed'
    ) >= p.duration_months)
  ))`;

/** The planned expenses of a month, by due date. */
export async function readPlannedMonth(db: ReadDb, userId: string, month: string) {
  const active = await db.query<ActiveExpenseRow>(
    `SELECT p.id,p.name,p.description,p.bucket_id AS "bucketId",b.name AS "bucketName",b.icon AS "bucketIcon",b.color AS "bucketColor",b.type AS "bucketType",
          p.amount_cents::text AS "amountCents",p.category,o.amount_cents::text AS "occurrenceAmountCents",to_char(o.due_date,'YYYY-MM-DD') AS "occurrenceDueDate",p.amount_mode AS "amountMode",
          p.frequency,p.due_rule AS "dueRule",p.due_day AS "dueDay",to_char(p.due_date,'YYYY-MM-DD') AS "dueDate",
          to_char(p.start_month,'YYYY-MM') AS "startMonth",p.duration_months AS "durationMonths",
          COALESCE(o.status,'open') AS status,COALESCE(SUM(pp.amount_cents),0)::text AS "actualAmountCents",
            COUNT(pp.id)::integer AS "paymentCount",o.completed_at AS "completedAt",
            COALESCE(v.included_in_estimated_total,true) AS "includedInEstimatedTotal"
     FROM planned_expenses p
     JOIN buckets b ON b.id=p.bucket_id AND b.user_id=p.user_id
     LEFT JOIN planned_expense_occurrences o ON o.planned_expense_id=p.id AND o.user_id=p.user_id AND o.period=$2::date
     LEFT JOIN planned_expense_payments pp ON pp.occurrence_id=o.id AND pp.user_id=p.user_id
     LEFT JOIN LATERAL (
       SELECT included_in_estimated_total
       FROM planned_expense_estimated_total_visibility
       WHERE planned_expense_id=p.id AND user_id=p.user_id AND effective_month <= $2::date
       ORDER BY effective_month DESC LIMIT 1
     ) v ON TRUE
     WHERE p.user_id=$1 AND (
       -- Keep a materialized occurrence visible even after its plan is
       -- archived, so its payment can still be corrected or cancelled.
       o.id IS NOT NULL
       OR (p.archived_at IS NULL AND NOT (${finishedPlan}) AND (
         (p.frequency='monthly' AND p.start_month <= $2::date
           AND (p.duration_months IS NULL OR (p.start_month + (p.duration_months || ' months')::interval)::date > $2::date))
         OR (p.frequency IN ('bimonthly','quarterly','semiannual','annual') AND p.start_month <= $2::date
           AND (
             (EXTRACT(YEAR FROM $2::date)::integer*12 + EXTRACT(MONTH FROM $2::date)::integer)
             - (EXTRACT(YEAR FROM p.start_month)::integer*12 + EXTRACT(MONTH FROM p.start_month)::integer)
           ) % CASE p.frequency WHEN 'bimonthly' THEN 2 WHEN 'quarterly' THEN 3 WHEN 'semiannual' THEN 6 ELSE 12 END = 0)
         OR (p.frequency='once' AND p.start_month=$2::date)
       ))
     )
     GROUP BY p.id,b.id,o.id,v.included_in_estimated_total
     ORDER BY p.name,p.id`,
    [userId, monthStart(month)],
  );
  const expenses = active.rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    bucketId: row.bucketId,
    bucketName: row.bucketName,
    bucketIcon: row.bucketIcon,
    bucketColor: row.bucketColor,
    bucketType: row.bucketType,
    amountCents: row.occurrenceAmountCents ?? row.amountCents,
    configuredAmountCents: row.amountCents,
    amountMode: row.amountMode,
    frequency: row.frequency,
    dueRule: row.dueRule,
    dueDay: row.dueDay,
    // The first day stored for "during the month" only orders the list: it is not a due date.
    dueDate: row.dueRule === 'month' ? null : row.occurrenceDueDate ?? row.dueDate,
    startMonth: row.startMonth,
    durationMonths: row.durationMonths,
    period: month,
    status: row.status,
    actualAmountCents: row.actualAmountCents,
    paymentCount: row.paymentCount,
    completedAt: row.completedAt,
    archivedAt: null,
    includedInEstimatedTotal: row.includedInEstimatedTotal,
    scheduledDate: row.occurrenceDueDate ?? dueDateFor({
      id: row.id,
      name: row.name,
      bucketId: row.bucketId,
      amountCents: row.amountCents,
      frequency: row.frequency,
      dueRule: row.dueRule,
      dueDay: row.dueDay,
      dueDate: row.dueDate,
      startMonth: row.startMonth,
      durationMonths: row.durationMonths,
      archivedAt: null,
    }, month),
  }));
  expenses.sort((left, right) => left.scheduledDate.localeCompare(right.scheduledDate) || left.name.localeCompare(right.name));
  return expenses;
}
export type PlannedOccurrence = Awaited<ReturnType<typeof readPlannedMonth>>[number];

/** The plans archived, or over by the given month. */
export async function readEndedPlans(db: ReadDb, userId: string, month: string) {
  const ended = await db.query<EndedExpenseRow>(
    `SELECT p.id,p.name,p.description,p.bucket_id AS "bucketId",b.name AS "bucketName",b.icon AS "bucketIcon",b.color AS "bucketColor",b.type AS "bucketType",
          p.amount_cents::text AS "amountCents",p.category,p.amount_mode AS "amountMode",p.frequency,
            p.due_rule AS "dueRule",p.due_day AS "dueDay",p.due_date AS "dueDate",
            to_char(p.start_month,'YYYY-MM') AS "startMonth",p.duration_months AS "durationMonths",
            p.archived_at AS "archivedAt",
            CASE WHEN p.archived_at IS NOT NULL THEN 'archived' ELSE 'expired' END AS "endedReason"
     FROM planned_expenses p
     JOIN buckets b ON b.id=p.bucket_id AND b.user_id=p.user_id
     WHERE p.user_id=$1 AND (
       p.archived_at IS NOT NULL
       OR (p.frequency='once' AND p.start_month < $2::date)
       OR (p.frequency='monthly' AND p.duration_months IS NOT NULL
           AND (p.start_month + (p.duration_months || ' months')::interval)::date <= $2::date)
     )
     ORDER BY p.archived_at DESC NULLS LAST,p.name,p.id`,
    [userId, monthStart(month)],
  );
  return ended.rows.map(endedExpense);
}
