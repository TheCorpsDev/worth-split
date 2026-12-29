import { z } from 'zod';
import { total } from '../../domain/money.js';
import { plannedSummary } from '../../domain/planned.js';
import { monthSchema } from '../../http/validation.js';
import { monthAfter } from '../../services/plannedSchedule.js';
import { readDashboard } from '../../services/reads/dashboard.js';
import { readPlannedMonth, type PlannedOccurrence } from '../../services/reads/planned.js';
import { bucketInput, defineTool, findBucket, type ToolContext } from '../kit.js';
import { expenseView } from '../views.js';

const MAX_EXPENSES = 200;

function totalsOf({ money }: ToolContext, expenses: PlannedOccurrence[]) {
  const { pendingCents, actualCents } = plannedSummary(expenses);
  return { stillToPay: money(pendingCents), paid: money(actualCents) };
}
function groupedBy(context: ToolContext, expenses: PlannedOccurrence[], name: (expense: PlannedOccurrence) => string) {
  const groups = new Map<string, PlannedOccurrence[]>();
  for (const expense of expenses) groups.set(name(expense), [...(groups.get(name(expense)) ?? []), expense]);
  return [...groups].map(([group, items]) => ({ name: group, ...totalsOf(context, items) }));
}

export const listPlannedExpenses = defineTool({
  name: 'list_planned_expenses',
  description: 'Planned expenses (subscriptions, instalments, one-off and others) for 1 to 12 months, with due dates, what was paid and what is still to pay, and totals by month, category and bucket. '
    + 'Totals leave out the expenses with countedInTotals false from "stillToPay". Future months assume that the plans stay as they are today.',
  input: z.strictObject({
    from: monthSchema.optional().describe('First month, as YYYY-MM. This month if missing'),
    months: z.number().int().min(1).max(12).default(1),
    bucket: bucketInput.optional(),
  }),
  run: async (context, input) => {
    const { db, userId, today, money } = context;
    const bucket = input.bucket === undefined ? null : findBucket((await readDashboard(db, userId, today)).buckets, input.bucket);
    const first = input.from ?? today.slice(0, 7);
    const months: { month: string; expenses: PlannedOccurrence[] }[] = [];
    for (let offset = 0; offset < input.months; offset += 1) {
      const month = monthAfter(first, offset);
      months.push({ month, expenses: (await readPlannedMonth(db, userId, month)).filter((expense) => !bucket || expense.bucketId === bucket.id) });
    }
    let room = MAX_EXPENSES;
    const summaries = months.map(({ expenses }) => plannedSummary(expenses));
    return {
      today, bucket: bucket?.name ?? null,
      total: { stillToPay: money(total(summaries.map((summary) => summary.pendingCents))), paid: money(total(summaries.map((summary) => summary.actualCents))) },
      months: months.map(({ month, expenses }) => {
        const shown = expenses.slice(0, room);
        room -= shown.length;
        return {
          month, ...totalsOf(context, expenses),
          byCategory: groupedBy(context, expenses, (expense) => expense.category), byBucket: groupedBy(context, expenses, (expense) => expense.bucketName),
          expenses: shown.map((expense) => expenseView(context, expense)), notShown: expenses.length - shown.length,
        };
      }),
    };
  },
});
