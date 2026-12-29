import { total } from './money.js';

export type PercentageShare = { id: string; basisPoints: number };
export const TOTAL_BASIS_POINTS = 10000;

/** The bucket that takes the cents left over by rounding: the chosen one if it has a share, else the first one that has. */
export function remainderTarget(shares: PercentageShare[], chosenId: string | null): string | null {
  const withShare = shares.filter((share) => share.basisPoints > 0);
  return withShare.find((share) => share.id === chosenId)?.id ?? withShare[0]?.id ?? null;
}

/**
 * Splits an amount in whole cents by percentage. Each share is rounded down, and
 * when the percentages total 100% the cents left over go to the remainder bucket,
 * so the parts always add up to the amount. Below 100% nothing is added: the rest
 * is still to be assigned.
 */
export function splitByPercentage(totalCents: bigint, shares: PercentageShare[], chosenRemainderId: string | null): Map<string, bigint> {
  const parts = new Map(shares.map((share) => [share.id, (totalCents * BigInt(share.basisPoints)) / BigInt(TOTAL_BASIS_POINTS)]));
  const points = shares.reduce((sum, share) => sum + share.basisPoints, 0);
  const target = remainderTarget(shares, chosenRemainderId);
  if (points === TOTAL_BASIS_POINTS && target) parts.set(target, parts.get(target)! + totalCents - total([...parts.values()]));
  return parts;
}

/** Names of template buckets that can no longer take part (archived since the template was saved). */
export function unavailableBuckets(items: { bucketId: string; bucketName: string }[], active: { id: string }[]): string[] {
  const ids = new Set(active.map((bucket) => bucket.id));
  return items.filter((item) => !ids.has(item.bucketId)).map((item) => item.bucketName);
}
