import type { Bucket } from '../types';

export type Withdrawal={name:string;cents:bigint};

/** The protected buckets among those losing money; losses of zero or less are not withdrawals. */
export function protectedWithdrawals(losses:{bucket:Pick<Bucket,'name'|'withdrawalProtected'>|undefined;cents:bigint}[]):Withdrawal[]{
  return losses.flatMap(({bucket,cents})=>bucket?.withdrawalProtected&&cents>0n?[{name:bucket.name,cents}]:[]);
}
