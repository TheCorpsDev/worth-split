import { total } from './money.js';

export type PlannedAmounts = { status: 'open' | 'completed'; amountCents: string; actualAmountCents: string; includedInEstimatedTotal: boolean };

/** Still to pay for an occurrence: while it is open, what was planned minus the charges already recorded, never negative. */
export function pendingAmount(expense: Pick<PlannedAmounts, 'status' | 'amountCents' | 'actualAmountCents'>): bigint {
  const planned = BigInt(expense.amountCents);
  if (expense.status !== 'open') return planned;
  const remaining = planned - BigInt(expense.actualAmountCents);
  return remaining > 0n ? remaining : 0n;
}

/** Month totals: what is left out of the estimated total is not counted as still to pay, but what was paid for it is. */
export function plannedSummary(expenses: PlannedAmounts[]): { pendingCents: bigint; actualCents: bigint } {
  return {
    pendingCents: total(expenses.filter((expense) => expense.status === 'open' && expense.includedInEstimatedTotal).map(pendingAmount)),
    actualCents: total(expenses.map((expense) => BigInt(expense.actualAmountCents))),
  };
}

/** What the Home calls "after the planned ones": the total minus what is still to pay this month, from any bucket. */
export const leftAfterPlanned = (totalCents: bigint, pendingCents: bigint) => totalCents - pendingCents;
