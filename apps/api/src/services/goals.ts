import { z } from 'zod';
import { positiveCentsSchema } from '../http/validation.js';

/** A calendar day as `YYYY-MM-DD`, rejecting dates that do not exist (31 February). */
export const goalDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}, 'Invalid date');

/** Goal fields of a bucket: absent keeps the stored value, null clears it. */
export const goalFields = {
  goalTargetCents: positiveCentsSchema.nullish(),
  goalDate: goalDateSchema.nullish(),
};
