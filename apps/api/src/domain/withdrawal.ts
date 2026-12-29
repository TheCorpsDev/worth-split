export type Withdrawal = { name: string; cents: bigint };

/** The protected buckets among those losing money; losses of zero or less are not withdrawals. */
export function protectedWithdrawals(losses: { bucket: { name: string; withdrawalProtected: boolean }; cents: bigint }[]): Withdrawal[] {
  return losses.flatMap(({ bucket, cents }) => (bucket.withdrawalProtected && cents > 0n ? [{ name: bucket.name, cents }] : []));
}
