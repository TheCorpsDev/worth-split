import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';

export const PRODUCT_TYPES = [
  'current_account', 'savings_account', 'deposit_account', 'postal_savings', 'investment_account', 'pension_fund', 'prepaid_card', 'cash', 'other',
] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

/** Collapses runs of whitespace, so "Poste  Italiane " and "Poste Italiane" are the same name. */
export const cleanInstitution = (value: string) => value.normalize('NFC').replace(/\s+/g, ' ').trim();

// Absent stays undefined (keep the stored value); null or empty text becomes null (clear it).
const optionalText = (max: number) =>
  z.string().trim().max(max).nullish().transform((value) => (value === undefined ? undefined : value || null));

/**
 * Institution details of a bucket. Each field is independent: absent keeps the
 * stored value (older clients never send them), null or an empty string clears it.
 */
export const institutionFields = {
  institution: optionalText(60),
  productType: z.enum(PRODUCT_TYPES).nullish(),
  accountReference: optionalText(40),
};

type Queryable = Pick<Pool | PoolClient, 'query'>;

/**
 * Names are matched ignoring case, so typing "poste italiane" next to an
 * existing "Poste Italiane" joins that group instead of creating a second one.
 * The spelling already stored wins, except on the bucket being edited itself,
 * so a lone bucket can still fix the capitalisation of its own institution.
 */
export async function canonicalInstitution(db: Queryable, userId: string, name: string | null, exceptBucketId: string | null = null): Promise<string | null> {
  if (name === null) return null;
  const cleaned = cleanInstitution(name);
  if (!cleaned) return null;
  const known = await db.query<{ institution: string }>(
    `SELECT DISTINCT institution FROM buckets
     WHERE user_id=$1 AND archived_at IS NULL AND institution IS NOT NULL AND ($2::uuid IS NULL OR id<>$2) ORDER BY institution`,
    [userId, exceptBucketId],
  );
  const key = cleaned.toLocaleLowerCase('it-IT');
  return known.rows.find((row) => row.institution.toLocaleLowerCase('it-IT') === key)?.institution ?? cleaned;
}
