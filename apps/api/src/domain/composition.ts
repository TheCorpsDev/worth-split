export const GROUPINGS = ['bucket', 'institution', 'type'] as const;
export type Grouping = (typeof GROUPINGS)[number];

type Bucket = { id: string; name: string; type: string; institution: string | null; includeInTotal: boolean; balanceCents: string };
export type CompositionItem = {
  key: string;
  /** The bucket or institution name, or the type; null for the buckets without an institution. */
  name: string | null;
  balanceCents: bigint;
  /** Percentage of the total, with one decimal. */
  share: number;
  /** Change since the previous month; null when nothing of the group existed then. */
  deltaCents: bigint | null;
};

function groupOf(bucket: Bucket, grouping: Grouping): { key: string; name: string | null } {
  if (grouping === 'type') return { key: bucket.type, name: bucket.type };
  if (grouping === 'bucket') return { key: bucket.id, name: bucket.name };
  // Prefixed, so an institution called "none" is not the group without one.
  return bucket.institution ? { key: `institution:${bucket.institution}`, name: bucket.institution } : { key: 'none', name: null };
}

/**
 * How the total of a month splits by bucket, institution or type, largest first.
 * Only the buckets that count in the total are considered; past months use the
 * institution and type each bucket has today, the only ones stored.
 */
export function composition(month: Bucket[], previous: Pick<Bucket, 'id' | 'balanceCents'>[], grouping: Grouping): CompositionItem[] {
  const before = new Map(previous.map((bucket) => [bucket.id, BigInt(bucket.balanceCents)]));
  const groups = new Map<string, { key: string; name: string | null; balanceCents: bigint; before: bigint | null }>();
  let total = 0n;
  for (const bucket of month) {
    if (!bucket.includeInTotal) continue;
    const info = groupOf(bucket, grouping);
    const group = groups.get(info.key) ?? { ...info, balanceCents: 0n, before: null };
    const balance = BigInt(bucket.balanceCents);
    const past = before.get(bucket.id);
    group.balanceCents += balance;
    if (past !== undefined) group.before = (group.before ?? 0n) + past;
    total += balance;
    groups.set(info.key, group);
  }
  return [...groups.values()].map(({ before: past, ...group }) => ({
    ...group,
    share: total > 0n ? Number((group.balanceCents * 1000n) / total) / 10 : 0,
    deltaCents: past === null ? null : group.balanceCents - past,
  })).sort((a, b) => (b.balanceCents > a.balanceCents ? 1 : b.balanceCents < a.balanceCents ? -1 : 0));
}
