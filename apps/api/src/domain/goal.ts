import { monthAfter } from '../services/plannedSchedule.js';

/** Progress towards a goal bucket's target. The app shows the same numbers: `domainCases.json` keeps the two in step. */
export type GoalProgress = {
  /** Whole percent, 0 to 100 (rounded down, so 100 means the target is really reached). */
  percent: number;
  remainingCents: bigint;
  reached: boolean;
  /** The date has passed and the target is not reached. */
  overdue: boolean;
  /** What to set aside each month to arrive on time; null without a future date or once reached. */
  monthlyCents: bigint | null;
};

const DAY_MS = 86_400_000;
const MONTH_DAYS = 30.4375;

/** Months left to a day, rounded and at least one; null once it has passed. */
export function monthsUntil(day: string, today: string): bigint | null {
  const daysLeft = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
  return daysLeft < 0 ? null : BigInt(Math.max(1, Math.round(daysLeft / MONTH_DAYS)));
}

/** `today` and `goalDate` are calendar days as `YYYY-MM-DD`; `today` is the Italian one (`romeDate`). */
export function goalProgress(balanceCents: bigint, targetCents: bigint, goalDate: string | null, today: string): GoalProgress {
  const reached = balanceCents >= targetCents;
  const remainingCents = reached ? 0n : targetCents - balanceCents;
  const percent = balanceCents <= 0n ? 0 : reached ? 100 : Number((balanceCents * 100n) / targetCents);
  let overdue = false;
  let monthlyCents: bigint | null = null;
  if (goalDate && !reached) {
    const months = monthsUntil(goalDate, today);
    if (months === null) overdue = true;
    else monthlyCents = (remainingCents + months - 1n) / months;
  }
  return { percent, remainingCents, reached, overdue, monthlyCents };
}

export type SavingPlan = {
  /** Monthly deposits still needed; null when they would take more than a century. */
  monthsNeeded: number | null;
  /** The month, as YYYY-MM, of the last of them. */
  reachedAround: string | null;
  /** The balance at the wanted date, going on until then; null without a date to come. */
  balanceByDateCents: bigint | null;
  /** Null without a date. */
  inTime: boolean | null;
};

/**
 * Where a monthly deposit leads. Months are counted as in `goalProgress`, so
 * that putting aside exactly its `monthlyCents` always arrives in time.
 */
export function savingPlan(balanceCents: bigint, targetCents: bigint, perMonthCents: bigint, byDate: string | null, today: string): SavingPlan {
  const { remainingCents, reached } = goalProgress(balanceCents, targetCents, byDate, today);
  const monthsLeft = byDate && monthsUntil(byDate, today);
  const balanceByDateCents = monthsLeft ? balanceCents + perMonthCents * monthsLeft : null;
  const inTime = byDate ? reached || (balanceByDateCents !== null && balanceByDateCents >= targetCents) : null;
  const deposits = reached ? 0n : perMonthCents > 0n ? (remainingCents + perMonthCents - 1n) / perMonthCents : null;
  if (deposits === null || deposits > 1200n) return { monthsNeeded: null, reachedAround: null, balanceByDateCents, inTime };
  const month = monthAfter(today.slice(0, 7), Number(deposits));
  // Rounded months can end a few days past the date: in time means by its month.
  return { monthsNeeded: Number(deposits), reachedAround: byDate && inTime && !reached && month > byDate.slice(0, 7) ? byDate.slice(0, 7) : month, balanceByDateCents, inTime };
}

/** Whether a bucket has a goal worth showing: it is a goal bucket and a target is set. */
export const hasGoal = <T extends { type: string; goalTargetCents: string | null }>(bucket: T): bucket is T & { goalTargetCents: string } =>
  bucket.type === 'goal' && !!bucket.goalTargetCents;
