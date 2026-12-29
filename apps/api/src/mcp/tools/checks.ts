import { z } from 'zod';
import { romeDate } from '../../services/plannedDueReminders.js';
import { readDashboard } from '../../services/reads/dashboard.js';
import { readInstitutions } from '../../services/reads/institutions.js';
import { readPlannedMonth, type PlannedOccurrence } from '../../services/reads/planned.js';
import { defineTool } from '../kit.js';
import { expenseView, stillToPay } from '../views.js';

const DUE_DAYS = 7;

export const getChecks = defineTool({
  name: 'get_checks',
  description: 'What needs attention: institutions whose real balance differs from their buckets (or was never checked), buckets whose balance is due for a check, '
    + `and planned expenses of this month past their day or due within ${DUE_DAYS} days. "difference" is the real balance minus the buckets. `
    + 'Where holdsInvestments is true the difference can simply be the market gain, because buckets count the money paid in.',
  input: z.strictObject({}),
  run: async (context) => {
    const { db, userId, today, money } = context;
    const { buckets } = await readDashboard(db, userId, today);
    const invested = new Set(buckets.filter((bucket) => bucket.type === 'investment' || bucket.type === 'pension' || bucket.valueTracking !== null).map((bucket) => bucket.id));
    const last = new Date(Date.parse(`${today}T00:00:00Z`) + DUE_DAYS * 86_400_000).toISOString().slice(0, 10);
    const owed = (expense: PlannedOccurrence) => expense.includedInEstimatedTotal && stillToPay(expense) > 0n;
    const thisMonth = (await readPlannedMonth(db, userId, today.slice(0, 7))).filter(owed);
    const nextMonth = last.slice(0, 7) === today.slice(0, 7) ? [] : (await readPlannedMonth(db, userId, last.slice(0, 7))).filter(owed);
    const dated = [...thisMonth, ...nextMonth].filter((expense) => expense.dueRule !== 'month');
    const view = (expense: PlannedOccurrence) => expenseView(context, expense);
    return {
      today,
      institutions: (await readInstitutions(db, userId)).map((institution) => ({
        name: institution.name, inBuckets: money(institution.balanceCents), realBalance: institution.actualBalanceCents === null ? null : money(institution.actualBalanceCents),
        difference: institution.differenceCents === null ? null : money(institution.differenceCents),
        status: institution.differenceCents === null ? 'never_checked' : BigInt(institution.differenceCents) === 0n ? 'matches' : 'differs',
        checkedOn: institution.checkedAt && romeDate(institution.checkedAt), holdsInvestments: institution.bucketIds.some((id) => invested.has(id)),
      })),
      bucketsToCheck: buckets.flatMap((bucket) => (bucket.updateReminder?.dueOn ? [{ bucket: bucket.name, waitingSince: bucket.updateReminder.dueOn }] : [])),
      pastTheirDay: dated.filter((expense) => expense.scheduledDate < today).map(view),
      dueSoon: dated.filter((expense) => expense.scheduledDate >= today && expense.scheduledDate <= last).map(view),
      anyDayThisMonth: thisMonth.filter((expense) => expense.dueRule === 'month').map(view),
    };
  },
});
