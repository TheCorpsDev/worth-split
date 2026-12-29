import { z } from 'zod';
import { composition, GROUPINGS } from '../../domain/composition.js';
import { goalProgress, hasGoal } from '../../domain/goal.js';
import { occurrence } from '../../services/balanceReminders.js';
import { readDashboard, type DashboardBucket } from '../../services/reads/dashboard.js';
import { readTrends, type TrendMonth } from '../../services/reads/trends.js';
import { defineTool, type ToolContext } from '../kit.js';
import { goalView } from '../views.js';

const MAX_GROUPS = 40;

export const getTrends = defineTool({
  name: 'get_trends',
  description: 'Net worth at the end of each month, up to 36 months, or how it splits by bucket, institution or type. The current month is not over yet. '
    + 'Only today\'s active buckets are counted, also in past months, with the institution and type they have today. Market value is not included.',
  input: z.strictObject({
    months: z.number().int().min(1).max(36).default(12),
    groupBy: z.enum(['total', ...GROUPINGS]).default('total'),
  }),
  run: async ({ db, userId, today, money }, input) => {
    const all = await readTrends(db, userId);
    const start = Math.max(0, all.length - input.months);
    const months = all.slice(start);
    if (input.groupBy === 'total') {
      return {
        today, months: months.map((month, index) => {
          const previous = all[start + index - 1];
          return { month: month.month, netWorth: money(month.totalCents), change: previous ? money(BigInt(month.totalCents) - BigInt(previous.totalCents)) : null };
        }),
      };
    }
    const { groupBy } = input;
    const byMonth = months.map((month) => ({ month: month.month, groups: new Map(composition(month.buckets, [], groupBy).map((group) => [group.key, group])) }));
    const latest = [...(byMonth.at(-1)?.groups.values() ?? [])];
    return {
      today, groupBy, months: byMonth.map(({ month }) => month),
      // In the order of the months above; null while the group did not exist.
      groups: latest.slice(0, MAX_GROUPS).map((group) => {
        const first = byMonth[0]?.groups.get(group.key);
        return {
          name: group.name ?? '(no institution)', now: money(group.balanceCents), sharePercent: group.share,
          changeOverPeriod: first ? money(group.balanceCents - first.balanceCents) : null,
          balances: byMonth.map(({ groups }) => { const then = groups.get(group.key); return then ? money(then.balanceCents).text : null; }),
        };
      }),
      groupsNotShown: Math.max(0, latest.length - MAX_GROUPS),
    };
  },
});

/** Average monthly change of a bucket over its last complete months, three at most. */
export function recentPace(trends: TrendMonth[], bucketId: string, currentMonth: string): { months: number; perMonth: bigint } | null {
  const balances = trends.filter((month) => month.month < currentMonth).map((month) => month.buckets.find((bucket) => bucket.id === bucketId)?.balanceCents);
  const months = Math.min(3, balances.filter((balance) => balance !== undefined).length);
  if (!months) return null;
  // Before it existed a bucket held nothing.
  const change = BigInt(balances.at(-1)!) - BigInt(balances.at(-1 - months) ?? '0');
  return { months, perMonth: change / BigInt(months) };
}

function goalPace({ money, today }: ToolContext, bucket: DashboardBucket & { goalTargetCents: string }, trends: TrendMonth[]) {
  const pace = recentPace(trends, bucket.id, today.slice(0, 7));
  if (!pace) return null;
  const { remainingCents, monthlyCents, reached } = goalProgress(BigInt(bucket.balanceCents), BigInt(bucket.goalTargetCents), bucket.goalDate, today);
  const monthsLeft = pace.perMonth > 0n && !reached ? (remainingCents + pace.perMonth - 1n) / pace.perMonth : null;
  return {
    completeMonthsConsidered: pace.months, averagePerMonth: money(pace.perMonth),
    enoughForTheDate: monthlyCents === null ? null : pace.perMonth >= monthlyCents,
    reachedAround: monthsLeft !== null && monthsLeft <= 1200n ? occurrence(today, 1, Number(monthsLeft)).slice(0, 7) : null,
  };
}

export const getGoals = defineTool({
  name: 'get_goals',
  description: 'Every goal bucket: target, progress, what is missing, what to set aside each month to arrive on time, whether the date has passed, and the pace of the last 3 complete months.',
  input: z.strictObject({}),
  run: async (context) => {
    const { db, userId, today, money } = context;
    const { buckets } = await readDashboard(db, userId, today);
    const trends = await readTrends(db, userId);
    return {
      today,
      goals: buckets.filter(hasGoal).map((bucket) => ({ bucket: bucket.name, balance: money(bucket.balanceCents), ...goalView(context, bucket), pace: goalPace(context, bucket, trends) })),
      goalBucketsWithoutTarget: buckets.filter((bucket) => bucket.type === 'goal' && !hasGoal(bucket)).map((bucket) => bucket.name),
    };
  },
});
