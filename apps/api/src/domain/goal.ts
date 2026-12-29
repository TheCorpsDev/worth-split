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

/** `today` and `goalDate` are calendar days as `YYYY-MM-DD`; `today` is the Italian one (`romeDate`). */
export function goalProgress(balanceCents: bigint, targetCents: bigint, goalDate: string | null, today: string): GoalProgress {
  const reached = balanceCents >= targetCents;
  const remainingCents = reached ? 0n : targetCents - balanceCents;
  const percent = balanceCents <= 0n ? 0 : reached ? 100 : Number((balanceCents * 100n) / targetCents);
  let overdue = false;
  let monthlyCents: bigint | null = null;
  if (goalDate && !reached) {
    const daysLeft = Math.round((Date.parse(`${goalDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
    if (daysLeft < 0) overdue = true;
    else {
      const months = BigInt(Math.max(1, Math.round(daysLeft / MONTH_DAYS)));
      monthlyCents = (remainingCents + months - 1n) / months;
    }
  }
  return { percent, remainingCents, reached, overdue, monthlyCents };
}

/** Whether a bucket has a goal worth showing: it is a goal bucket and a target is set. */
export const hasGoal = <T extends { type: string; goalTargetCents: string | null }>(bucket: T): bucket is T & { goalTargetCents: string } =>
  bucket.type === 'goal' && !!bucket.goalTargetCents;
