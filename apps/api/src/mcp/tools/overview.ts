import { z } from 'zod';
import { leftAfterPlanned, plannedSummary } from '../../domain/planned.js';
import { readDashboard } from '../../services/reads/dashboard.js';
import { findMovements } from '../../services/reads/movements.js';
import { readPlannedMonth } from '../../services/reads/planned.js';
import { bucketInput, defineTool, findBucket } from '../kit.js';
import { bucketView, expenseView, investedTotals, movementView } from '../views.js';

export const getOverview = defineTool({
  name: 'get_overview',
  description: 'Net worth now, its change this month, planned expenses still to pay this month and what is left after them, plus every active bucket. '
    + 'Net worth counts the money paid in, not the market value, and only the buckets included in it; "stillToPayThisMonth" counts the expenses of every bucket. Start here.',
  input: z.strictObject({}),
  run: async (context) => {
    const { db, userId, today, money } = context;
    const dashboard = await readDashboard(db, userId, today);
    const planned = plannedSummary(await readPlannedMonth(db, userId, today.slice(0, 7)));
    return {
      today, currency: 'EUR',
      netWorth: money(dashboard.totalCents), changeThisMonth: money(dashboard.monthlyChangeCents),
      stillToPayThisMonth: money(planned.pendingCents), paidThisMonth: money(planned.actualCents),
      leftAfterPlanned: money(leftAfterPlanned(BigInt(dashboard.totalCents), planned.pendingCents)),
      investments: investedTotals(context, dashboard.buckets),
      buckets: dashboard.buckets.map((bucket) => bucketView(context, bucket)),
    };
  },
});

export const getBucket = defineTool({
  name: 'get_bucket',
  description: 'One active bucket in detail: balance, goal, market value, planned expenses of this month and the last 10 movements.',
  input: z.strictObject({ bucket: bucketInput }),
  run: async (context, input) => {
    const { db, userId, today } = context;
    const bucket = findBucket((await readDashboard(db, userId, today)).buckets, input.bucket);
    const planned = (await readPlannedMonth(db, userId, today.slice(0, 7))).filter((expense) => expense.bucketId === bucket.id);
    const { movements, hasMore } = await findMovements(db, userId, { bucketId: bucket.id }, { limit: 10, offset: 0 });
    return {
      today, ...bucketView(context, bucket),
      balanceCheck: bucket.updateReminder && { everyMonths: bucket.updateReminder.everyMonths, waitingSince: bucket.updateReminder.dueOn, nextOn: bucket.updateReminder.nextOn },
      plannedThisMonth: planned.map((expense) => expenseView(context, expense)),
      lastMovements: movements.map((movement) => movementView(context, movement)), hasMoreMovements: hasMore,
    };
  },
});
