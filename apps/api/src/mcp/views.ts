import { goalProgress, hasGoal } from '../domain/goal.js';
import { gainTenths, marketView } from '../domain/marketValue.js';
import { total } from '../domain/money.js';
import { pendingAmount } from '../domain/planned.js';
import { monthAfter } from '../services/plannedSchedule.js';
import type { DashboardBucket } from '../services/reads/dashboard.js';
import type { FoundMovement } from '../services/reads/movements.js';
import type { PlannedOccurrence } from '../services/reads/planned.js';
import { percentOf, type ToolContext } from './kit.js';

// Fields are always picked one by one: rows also hold what must not leave the
// server (account references, descriptions, logos).

export function marketValueView({ money }: ToolContext, bucket: DashboardBucket) {
  const view = marketView(bucket.balanceCents, bucket.marketValue);
  return view && {
    value: money(view.valueCents), gain: money(view.gainCents), gainPercent: percentOf(view.gainTenths),
    valuedOn: view.valuedOn, estimatedAfterLaterMovements: view.estimated,
  };
}

export function goalView({ money, today }: ToolContext, bucket: DashboardBucket) {
  if (!hasGoal(bucket)) return null;
  const progress = goalProgress(BigInt(bucket.balanceCents), BigInt(bucket.goalTargetCents), bucket.goalDate, today);
  return {
    target: money(bucket.goalTargetCents), percent: progress.percent, remaining: money(progress.remainingCents), reached: progress.reached,
    date: bucket.goalDate, overdue: progress.overdue, neededPerMonth: progress.monthlyCents === null ? null : money(progress.monthlyCents),
  };
}

export function bucketView(context: ToolContext, bucket: DashboardBucket) {
  const { money } = context;
  return {
    id: bucket.id, name: bucket.name, type: bucket.type, institution: bucket.institution,
    balance: money(bucket.balanceCents), changeThisMonth: money(bucket.monthlyChangeCents),
    stillToPayThisMonth: money(bucket.plannedExpenseCents), leftAfterPlanned: money(BigInt(bucket.balanceCents) - BigInt(bucket.plannedExpenseCents)),
    includedInNetWorth: bucket.includeInTotal, withdrawalProtected: bucket.withdrawalProtected,
    goal: goalView(context, bucket), marketValue: marketValueView(context, bucket),
  };
}

/** Buckets with a market value, summed: money paid in against what it is worth. */
export function investedTotals({ money }: ToolContext, buckets: DashboardBucket[]) {
  const valued = buckets.flatMap((bucket) => {
    const view = marketView(bucket.balanceCents, bucket.marketValue);
    return view ? [{ paid: BigInt(bucket.balanceCents), value: view.valueCents }] : [];
  });
  if (!valued.length) return null;
  const paid = total(valued.map((item) => item.paid));
  const value = total(valued.map((item) => item.value));
  return { paidIn: money(paid), value: money(value), gain: money(value - paid), gainPercent: percentOf(gainTenths(value, paid)) };
}

/** Still to pay: nothing once an expense is settled, whatever was planned. */
export const stillToPay = (expense: PlannedOccurrence) => (expense.status === 'open' ? pendingAmount(expense) : 0n);

export function expenseView({ money }: ToolContext, expense: PlannedOccurrence) {
  return {
    name: expense.name, bucket: expense.bucketName, category: expense.category, frequency: expense.frequency,
    // "During the month" has no day of its own.
    dueOn: expense.dueRule === 'month' ? null : expense.scheduledDate,
    lastMonth: expense.frequency === 'monthly' && expense.durationMonths !== null ? monthAfter(expense.startMonth, expense.durationMonths - 1) : null,
    settled: expense.status === 'completed', amountIsEstimated: expense.amountMode === 'estimated',
    planned: money(expense.amountCents), paid: money(expense.actualAmountCents), stillToPay: money(stillToPay(expense)),
    countedInTotals: expense.includedInEstimatedTotal,
  };
}

export function movementView({ money }: ToolContext, movement: FoundMovement) {
  return {
    at: movement.at, kind: movement.purpose, note: movement.note, plannedExpense: movement.plannedExpense,
    entries: movement.entries.map((entry) => ({ bucket: entry.bucketName, amount: money(entry.amountCents), balanceAfter: money(entry.balanceAfterCents) })),
  };
}
