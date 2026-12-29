import { z } from 'zod';
import { centsFromEuros } from '../../domain/euro.js';
import { goalProgress, hasGoal } from '../../domain/goal.js';
import { total } from '../../domain/money.js';
import { leftAfterPlanned, plannedSummary } from '../../domain/planned.js';
import { splitByPercentage, unavailableBuckets } from '../../domain/templates.js';
import { protectedWithdrawals } from '../../domain/withdrawal.js';
import { daySchema } from '../../http/validation.js';
import { occurrence } from '../../services/balanceReminders.js';
import { readDashboard, type DashboardBucket } from '../../services/reads/dashboard.js';
import { readPlannedMonth } from '../../services/reads/planned.js';
import { readTemplates, type DistributionTemplate } from '../../services/reads/templates.js';
import { bucketInput, defineTool, eurosInput, findBucket, ToolError, type ToolContext } from '../kit.js';
import { goalView } from '../views.js';

const share = z.strictObject({ bucket: bucketInput, amount: eurosInput });
const scenarioInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('purchase'), amount: eurosInput, bucket: bucketInput.optional().describe('Where the money comes from. Without it the answer lists the buckets that could cover it') }),
  z.strictObject({ action: z.literal('transfer'), amount: eurosInput, from: bucketInput, to: bucketInput }),
  z.strictObject({
    action: z.literal('distribution'),
    template: z.string().trim().min(1).max(60).optional().describe('Name or id of a saved template. Give this or "shares"'),
    amount: eurosInput.optional().describe('New money to distribute with the template. Needed by percentage templates'),
    shares: z.array(share).min(1).max(50).optional().describe('How much new money goes to each bucket'),
  }),
  z.strictObject({
    action: z.literal('monthly_saving'), bucket: bucketInput, amountPerMonth: eurosInput,
    target: eurosInput.optional().describe('Balance to reach. The goal of the bucket if missing'),
    byDate: daySchema.optional().describe('Day to arrive by, as YYYY-MM-DD. The date of the goal if missing'),
  }),
]);
type Scenario = z.output<typeof scenarioInput>;
type Changes = Map<string, bigint>;

const add = (changes: Changes, bucketId: string, cents: bigint) => changes.set(bucketId, (changes.get(bucketId) ?? 0n) + cents);

function findTemplate(templates: DistributionTemplate[], wanted: string): DistributionTemplate {
  const key = wanted.toLocaleLowerCase('it-IT');
  const found = templates.find((template) => template.id === wanted) ?? templates.find((template) => template.name.trim().toLocaleLowerCase('it-IT') === key);
  if (!found) throw new ToolError('TEMPLATE_NOT_FOUND', `No such template. The templates are: ${templates.map((template) => template.name).join(', ') || 'none'}`);
  return found;
}

/** The new money each bucket gets, and how much of the amount stays without one. */
async function distribute({ db, userId }: ToolContext, buckets: DashboardBucket[], scenario: Extract<Scenario, { action: 'distribution' }>, changes: Changes) {
  if ((scenario.template === undefined) === (scenario.shares === undefined)) throw new ToolError('INVALID_DISTRIBUTION', 'Give either "template" or "shares"');
  if (scenario.shares) {
    if (scenario.amount !== undefined) throw new ToolError('INVALID_DISTRIBUTION', '"amount" goes with "template": with "shares" the total is their sum');
    for (const item of scenario.shares) add(changes, findBucket(buckets, item.bucket).id, centsFromEuros(item.amount));
    return { unassigned: 0n, missing: [] as string[] };
  }
  const template = findTemplate(await readTemplates(db, userId), scenario.template!);
  const missing = unavailableBuckets(template.items, buckets);
  const items = template.items.filter((item) => buckets.some((bucket) => bucket.id === item.bucketId));
  if (template.mode === 'percentage' && scenario.amount === undefined) throw new ToolError('AMOUNT_NEEDED', 'This template splits by percentage: give the "amount" to distribute');
  const parts = template.mode === 'percentage'
    ? splitByPercentage(centsFromEuros(scenario.amount!), items.map((item) => ({ id: item.bucketId, basisPoints: item.percentageBasisPoints ?? 0 })), items.find((item) => item.receivesRemainder)?.bucketId ?? null)
    : new Map(items.map((item) => [item.bucketId, BigInt(item.amountCents ?? '0')]));
  for (const [bucketId, cents] of parts) if (cents > 0n) add(changes, bucketId, cents);
  const assigned = total([...parts.values()]);
  return { unassigned: scenario.amount === undefined ? 0n : centsFromEuros(scenario.amount) - assigned, missing };
}

function monthlySaving(context: ToolContext, buckets: DashboardBucket[], scenario: Extract<Scenario, { action: 'monthly_saving' }>) {
  const { today, money } = context;
  const bucket = findBucket(buckets, scenario.bucket);
  const target = scenario.target === undefined ? (hasGoal(bucket) ? BigInt(bucket.goalTargetCents) : null) : centsFromEuros(scenario.target);
  if (target === null) throw new ToolError('TARGET_NEEDED', 'This bucket has no goal: give the "target" balance');
  const byDate = scenario.byDate ?? (scenario.target === undefined ? bucket.goalDate : null);
  const balance = BigInt(bucket.balanceCents);
  const perMonth = centsFromEuros(scenario.amountPerMonth);
  const progress = goalProgress(balance, target, byDate, today);
  const deposits = (progress.remainingCents + perMonth - 1n) / perMonth;
  const reachedOn = deposits <= 1200n ? occurrence(today, 1, Number(deposits)) : null;
  return {
    bucket: bucket.name, balance: money(balance), target: money(target), remaining: money(progress.remainingCents), perMonth: money(perMonth),
    alreadyReached: progress.reached, monthsNeeded: reachedOn && Number(deposits), reachedOn,
    byDate, inTime: byDate && reachedOn ? reachedOn <= byDate : null, neededPerMonth: progress.monthlyCents === null ? null : money(progress.monthlyCents),
    assumes: 'The first deposit is one month from today and nothing else moves the bucket.',
  };
}

export const simulate = defineTool({
  name: 'simulate',
  description: 'What would change with a purchase, a transfer, a distribution of new money or a monthly saving. Nothing is saved. '
    + 'It returns facts, not a verdict: report the warnings, above all protected buckets and planned expenses left uncovered. '
    + 'WorthSplit knows no future income: if the user mentions some, pass it as assumedIncome and say that it is an assumption.',
  input: z.strictObject({
    scenario: scenarioInput,
    assumedIncome: z.array(share).max(10).optional().describe('Money the user expects to add to a bucket first. Not for monthly_saving'),
  }),
  run: async (context, { scenario, assumedIncome = [] }) => {
    const { db, userId, today, money } = context;
    const dashboard = await readDashboard(db, userId, today);
    const { buckets } = dashboard;
    if (scenario.action === 'monthly_saving') {
      if (assumedIncome.length) throw new ToolError('INVALID_SCENARIO', 'assumedIncome does not apply to monthly_saving');
      return { today, nothingSaved: true, action: scenario.action, ...monthlySaving(context, buckets, scenario) };
    }

    const income: Changes = new Map();
    for (const item of assumedIncome) add(income, findBucket(buckets, item.bucket).id, centsFromEuros(item.amount));
    const changes: Changes = new Map();
    let distribution: Awaited<ReturnType<typeof distribute>> | null = null;
    let amount = 0n;
    if (scenario.action === 'distribution') {
      distribution = await distribute(context, buckets, scenario, changes);
      amount = total([...changes.values()]);
    } else {
      amount = centsFromEuros(scenario.amount);
      if (scenario.action === 'transfer') {
        const from = findBucket(buckets, scenario.from);
        const to = findBucket(buckets, scenario.to);
        if (from.id === to.id) throw new ToolError('SAME_BUCKET', 'The two buckets are the same');
        add(changes, from.id, -amount);
        add(changes, to.id, amount);
      } else if (scenario.bucket !== undefined) add(changes, findBucket(buckets, scenario.bucket).id, -amount);
    }

    const pending = plannedSummary(await readPlannedMonth(db, userId, today.slice(0, 7))).pendingCents;
    const start = (bucket: DashboardBucket) => BigInt(bucket.balanceCents) + (income.get(bucket.id) ?? 0n);
    const end = (bucket: DashboardBucket) => start(bucket) + (changes.get(bucket.id) ?? 0n);
    const worth = (balance: (bucket: DashboardBucket) => bigint) => total(buckets.filter((bucket) => bucket.includeInTotal).map(balance));
    const before = worth(start);
    // A purchase with no bucket still lowers the net worth: where it comes from is what is left to choose.
    const undecided = scenario.action === 'purchase' && scenario.bucket === undefined;
    const after = worth(end) - (undecided ? amount : 0n);
    const planned = (bucket: DashboardBucket) => BigInt(bucket.plannedExpenseCents);

    const touched = buckets.filter((bucket) => (changes.get(bucket.id) ?? 0n) !== 0n);
    const warnings = touched.flatMap((bucket) => {
      const left = end(bucket);
      if (left < 0n) return [{ code: 'not_enough_money', bucket: bucket.name, missing: money(-left) }];
      const uncovered = planned(bucket) - left;
      // Only what this scenario causes: money coming in never uncovers anything.
      return uncovered > 0n && changes.get(bucket.id)! < 0n ? [{ code: 'planned_expenses_uncovered', bucket: bucket.name, missing: money(uncovered) }] : [];
    });
    return {
      today, nothingSaved: true, action: scenario.action, amount: money(amount),
      assumedIncome: assumedIncome.map((item) => ({ bucket: findBucket(buckets, item.bucket).name, amount: money(centsFromEuros(item.amount)) })),
      // WorthSplit refuses a movement that would leave a bucket below zero.
      possible: undecided ? null : !warnings.some((warning) => warning.code === 'not_enough_money'),
      netWorth: { before: money(before), after: money(after) },
      leftAfterPlanned: { before: money(leftAfterPlanned(before, pending)), after: money(leftAfterPlanned(after, pending)) },
      buckets: touched.map((bucket) => ({
        bucket: bucket.name, includedInNetWorth: bucket.includeInTotal, before: money(start(bucket)), change: money(changes.get(bucket.id)!), after: money(end(bucket)),
        stillToPayThisMonth: money(planned(bucket)), leftAfterPlanned: money(end(bucket) - planned(bucket)),
        goal: hasGoal(bucket) ? { before: goalView(context, { ...bucket, balanceCents: start(bucket).toString() }), after: goalView(context, { ...bucket, balanceCents: end(bucket).toString() }) } : null,
      })),
      warnings: [
        ...warnings,
        ...protectedWithdrawals(touched.map((bucket) => ({ bucket, cents: -changes.get(bucket.id)! }))).map(({ name, cents }) => ({ code: 'protected_bucket', bucket: name, amount: money(cents) })),
        ...(distribution?.missing ?? []).map((name) => ({ code: 'template_bucket_archived', bucket: name })),
        ...(distribution && distribution.unassigned !== 0n ? [{ code: distribution.unassigned > 0n ? 'money_left_to_assign' : 'template_exceeds_amount', amount: money(distribution.unassigned > 0n ? distribution.unassigned : -distribution.unassigned) }] : []),
      ],
      ...(undecided && {
        couldCoverIt: buckets.filter((bucket) => start(bucket) - planned(bucket) >= amount).slice(0, 20).map((bucket) => ({
          bucket: bucket.name, type: bucket.type, withdrawalProtected: bucket.withdrawalProtected, includedInNetWorth: bucket.includeInTotal,
          before: money(start(bucket)), after: money(start(bucket) - amount), leftAfterPlanned: money(start(bucket) - amount - planned(bucket)),
        })),
      }),
    };
  },
});
