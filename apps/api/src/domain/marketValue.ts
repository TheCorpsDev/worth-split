/** The last value read for a bucket; `investedCents` is the money in its securities, null when the value is typed by hand. */
export type LatestValuation = { valueCents: string; balanceCents: string; valuedOn: string; investedCents: string | null };

/** What a bucket is worth now, next to the money paid in (its balance). */
export type MarketView = {
  valueCents: bigint;
  /** Value minus money paid in: negative is a loss. */
  gainCents: bigint;
  /** Gain on the money paid in, in tenths of a percent; null when nothing is paid in. */
  gainTenths: bigint | null;
  /** Money moved after the value was read, so it has been carried over. */
  estimated: boolean;
  valuedOn: string;
};

export function gainTenths(valueCents: bigint, paidCents: bigint): bigint | null {
  if (paidCents <= 0n) return null;
  const gain = (valueCents - paidCents) * 1000n;
  // Rounded half away from zero, the way a percentage is usually read.
  return (gain + (gain < 0n ? -paidCents : paidCents) / 2n) / paidCents;
}

/** How one security did: cashback counts as money spent, so its shares are a gain of the bucket and not a rise in price. */
export function holdingGain(holding: { valueCents: string | null; costCents: string; cashbackCents: string }): { gainCents: bigint; gainTenths: bigint | null } | null {
  if (holding.valueCents === null) return null;
  const value = BigInt(holding.valueCents);
  const spent = BigInt(holding.costCents) + BigInt(holding.cashbackCents);
  return { gainCents: value - spent, gainTenths: gainTenths(value, spent) };
}

const positive = (cents: bigint) => (cents > 0n ? cents : 0n);

/**
 * Money added or taken out after the value was read moves the value by the same
 * amount: a new payment is neither a gain nor a loss. With securities only the
 * money not invested yet counts beside them, so a payment that covers purchases
 * already recorded leaves the value where it is.
 */
export function marketView(balanceCents: string, last: LatestValuation | null): MarketView | null {
  if (!last) return null;
  const paid = BigInt(balanceCents);
  const before = BigInt(last.balanceCents);
  const invested = last.investedCents === null ? null : BigInt(last.investedCents);
  const moved = invested === null ? paid - before : positive(paid - invested) - positive(before - invested);
  const valueCents = positive(BigInt(last.valueCents) + moved);
  return { valueCents, gainCents: valueCents - paid, gainTenths: gainTenths(valueCents, paid), estimated: moved !== 0n, valuedOn: last.valuedOn };
}
