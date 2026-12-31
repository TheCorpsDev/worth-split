import type { LatestValuation } from '../../domain/marketValue.js';
import { withReminder, type ReminderColumns, type UpdateReminder } from '../balanceReminders.js';
import { bucketLogoVersionColumnB } from '../bucketLogo.js';
import type { BucketType } from '../bucketTypes.js';
import type { ProductType } from '../institutions.js';
import { marketValueColumnB } from './marketValue.js';
import type { ReadDb } from './db.js';

type DashboardRow = {
  id: string;
  name: string;
  description: string | null;
  type: BucketType;
  balanceCents: string;
  currency: string;
  icon: string;
  color: string;
  monthlyTargetCents: string | null;
  sortOrder: number;
  includeInTotal: boolean;
  logoVersion: string | null;
  logoBackground: string;
  withdrawalProtected: boolean;
  valueTracking: 'manual' | 'automatic' | null;
  institution: string | null;
  productType: ProductType | null;
  accountReference: string | null;
  goalTargetCents: string | null;
  goalDate: string | null;
  marketValue: LatestValuation | null;
  monthlyChangeCents: string;
  plannedExpenseCents: string;
  /** Falso finché non arrivano i primi soldi: un saldo a zero da solo non lo dice. */
  hasMovements: boolean;
};
export type DashboardBucket = DashboardRow & { updateReminder: UpdateReminder | null };
export type Dashboard = { totalCents: string; monthlyChangeCents: string; buckets: DashboardBucket[] };

/** The active buckets with what the Home shows about them. `today` is the Italian calendar day. */
export async function readDashboard(db: ReadDb, userId: string, today: string): Promise<Dashboard> {
  const buckets = await db.query<DashboardRow & ReminderColumns>(
    `WITH current_month AS (
       SELECT date_trunc('month',now() AT TIME ZONE 'Europe/Rome')::date AS value
     )
     SELECT b.id,b.name,b.description,b.type,b.balance_cents::text AS "balanceCents",b.currency,b.icon,b.color,
            b.monthly_target_cents::text AS "monthlyTargetCents",b.sort_order AS "sortOrder",
            b.include_in_total AS "includeInTotal",
            ${bucketLogoVersionColumnB}, b.logo_background AS "logoBackground", b.withdrawal_protected AS "withdrawalProtected", b.value_tracking AS "valueTracking",
            b.update_reminder_months AS "reminderMonths",to_char(b.update_reminder_start_on,'YYYY-MM-DD') AS "reminderStartOn",
            to_char(b.balance_confirmed_at AT TIME ZONE 'Europe/Rome','YYYY-MM-DD') AS "balanceConfirmedOn",
            b.institution,b.product_type AS "productType",b.account_reference AS "accountReference",
            b.goal_target_cents::text AS "goalTargetCents",b.goal_date::text AS "goalDate",
            ${marketValueColumnB},
            COALESCE(monthly.change_cents,0)::text AS "monthlyChangeCents"
            ,COALESCE((
              SELECT SUM(GREATEST(COALESCE(o.amount_cents,p.amount_cents)-COALESCE(payments.amount_cents,0),0))
              FROM planned_expenses p
              LEFT JOIN planned_expense_occurrences o
                ON o.planned_expense_id=p.id AND o.user_id=p.user_id AND o.period=current_month.value
              LEFT JOIN LATERAL (
                SELECT COALESCE(SUM(pp.amount_cents),0) AS amount_cents
                FROM planned_expense_payments pp WHERE pp.occurrence_id=o.id AND pp.user_id=p.user_id
              ) payments ON TRUE
              LEFT JOIN LATERAL (
                SELECT included_in_estimated_total
                FROM planned_expense_estimated_total_visibility
                WHERE planned_expense_id=p.id AND user_id=p.user_id AND effective_month<=current_month.value
                ORDER BY effective_month DESC LIMIT 1
              ) visibility ON TRUE
              WHERE p.user_id=b.user_id AND p.bucket_id=b.id AND p.archived_at IS NULL
                AND COALESCE(visibility.included_in_estimated_total,true)
                -- A closed occurrence has already affected the bucket balance
                -- through its payments, so it must not reserve its estimate again.
                AND COALESCE(o.status,'open')='open'
                AND (
                  (p.frequency='monthly' AND p.start_month<=current_month.value
                    AND (p.duration_months IS NULL OR (p.start_month+(p.duration_months||' months')::interval)::date>current_month.value))
                  OR (p.frequency IN ('bimonthly','quarterly','semiannual','annual') AND p.start_month<=current_month.value
                    AND (
                      (EXTRACT(YEAR FROM current_month.value)::integer*12+EXTRACT(MONTH FROM current_month.value)::integer)
                      -(EXTRACT(YEAR FROM p.start_month)::integer*12+EXTRACT(MONTH FROM p.start_month)::integer)
                    )%CASE p.frequency WHEN 'bimonthly' THEN 2 WHEN 'quarterly' THEN 3 WHEN 'semiannual' THEN 6 ELSE 12 END=0)
                  OR (p.frequency='once' AND p.start_month=current_month.value)
                )
            ),0)::text AS "plannedExpenseCents",
            EXISTS(SELECT 1 FROM operation_entries moved WHERE moved.bucket_id=b.id) AS "hasMovements"
     FROM buckets b CROSS JOIN current_month
     -- This month's movements come from the (user, date) index and are summed
     -- once per bucket, instead of walking every entry of every bucket.
     LEFT JOIN (
       SELECT e.bucket_id, SUM(e.amount_cents) AS change_cents
       FROM operations o JOIN operation_entries e ON e.operation_id=o.id
       WHERE o.user_id=$1 AND o.occurred_at >= date_trunc('month', now())
       GROUP BY e.bucket_id
     ) monthly ON monthly.bucket_id=b.id
     WHERE b.user_id=$1 AND b.archived_at IS NULL ORDER BY b.sort_order`,
    [userId],
  );
  const included = buckets.rows.filter((row) => row.includeInTotal);
  return {
    totalCents: included.reduce((sum, row) => sum + BigInt(row.balanceCents), 0n).toString(),
    monthlyChangeCents: included.reduce((sum, row) => sum + BigInt(row.monthlyChangeCents), 0n).toString(),
    buckets: buckets.rows.map((row) => withReminder(row, today)),
  };
}
