import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { composition } from '../src/domain/composition.js';
import { goalProgress } from '../src/domain/goal.js';
import { holdingGain, marketView } from '../src/domain/marketValue.js';
import { leftAfterPlanned, pendingAmount, plannedSummary } from '../src/domain/planned.js';
import { splitByPercentage, unavailableBuckets } from '../src/domain/templates.js';
import { protectedWithdrawals } from '../src/domain/withdrawal.js';
import { romeDate } from '../src/services/plannedDueReminders.js';

// The same cases run against the app's own copy of these rules (apps/web/src/lib/domain.test.ts):
// the images are built apart, so this file is what keeps the two giving the same numbers.
const cases: Record<string, any[]> = JSON.parse(readFileSync(new URL('../../web/src/lib/domainCases.json', import.meta.url), 'utf8'));
const plain = (value: unknown) => JSON.parse(JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? item.toString() : item)));

describe('rules shared with the app', () => {
  it.each(cases.goal!)('goal $balanceCents of $targetCents by $goalDate, on $today', (item) => {
    expect(plain(goalProgress(BigInt(item.balanceCents), BigInt(item.targetCents), item.goalDate, item.today))).toEqual(item.expected);
  });
  it.each(cases.marketValue!)('market value with $balanceCents paid in', (item) => {
    expect(plain(marketView(item.balanceCents, item.marketValue))).toEqual(item.expected);
  });
  it.each(cases.holding!)('gain of a security worth $holding.valueCents', (item) => {
    expect(plain(holdingGain(item.holding))).toEqual(item.expected);
  });
  it.each(cases.planned!)('planned expenses of a month against $totalCents', (item) => {
    const summary = plannedSummary(item.expenses);
    expect(plain({ ...summary, leftCents: leftAfterPlanned(BigInt(item.totalCents), summary.pendingCents) })).toEqual(item.expected);
    expect(plain(item.expenses.map(pendingAmount))).toEqual(item.pendingEach);
  });
  it.each(cases.composition!)('composition by $grouping', (item) => {
    expect(plain(composition(item.month, item.previous, item.grouping).map((row) => [row.key, row.balanceCents, row.share, row.deltaCents]))).toEqual(item.expected);
  });
  it.each(cases.split!)('split of $totalCents', (item) => {
    const shares = item.shares.map(([id, basisPoints]: [string, number]) => ({ id, basisPoints }));
    expect(plain([...splitByPercentage(BigInt(item.totalCents), shares, item.remainder).values()])).toEqual(item.expected);
  });
  it.each(cases.withdrawal!)('protected buckets losing money', (item) => {
    const losses = item.losses.map(([name, withdrawalProtected, cents]: [string, boolean, string]) => ({ bucket: { name, withdrawalProtected }, cents: BigInt(cents) }));
    expect(plain(protectedWithdrawals(losses).map(({ name, cents }) => [name, cents]))).toEqual(item.expected);
  });
  it.each(cases.unavailable!)('template buckets no longer active', (item) => {
    expect(unavailableBuckets(item.items.map(([bucketId, bucketName]: [string, string]) => ({ bucketId, bucketName })), item.active.map((id: string) => ({ id })))).toEqual(item.expected);
  });
});

describe('the Italian day', () => {
  // The container runs in UTC: half past midnight in Italy is still the day before there.
  it('turns at the Italian midnight, in winter and in summer', () => {
    expect(['2026-12-31T22:59:59Z', '2026-12-31T23:00:00Z', '2027-06-30T21:59:59Z', '2027-06-30T22:00:00Z'].map((at) => romeDate(new Date(at)))).toEqual(['2026-12-31', '2027-01-01', '2027-06-30', '2027-07-01']);
  });
  it('makes a goal overdue from the Italian day after its date', () => {
    const at = (time: string) => goalProgress(0n, 50000n, '2026-12-31', romeDate(new Date(time)));
    expect(at('2026-12-31T22:30:00Z')).toMatchObject({ overdue: false, monthlyCents: 50000n });
    expect(at('2026-12-31T23:30:00Z')).toMatchObject({ overdue: true, monthlyCents: null });
  });
});
