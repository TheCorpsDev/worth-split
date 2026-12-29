import { z } from 'zod';
import { eurosPattern, euroText } from '../domain/euro.js';
import type { Locale } from '../i18n/locale.js';
import type { ReadDb } from '../services/reads/db.js';

/** An amount leaves the server exact and already written out, so that nobody has to divide or round it. */
export type Money = { cents: string; text: string };

export type ToolContext = {
  /** One connection in a read-only transaction: every read sees the same instant, and none can write. */
  db: ReadDb;
  userId: string;
  /** The Italian calendar day, as YYYY-MM-DD. */
  today: string;
  money: (cents: bigint | string) => Money;
};
export const moneyIn = (locale: Locale) => (cents: bigint | string): Money => ({ cents: cents.toString(), text: euroText(BigInt(cents), locale) });

export type Tool<Input extends z.ZodObject = z.ZodObject> = {
  name: string;
  description: string;
  input: Input;
  run: (context: ToolContext, input: z.output<Input>) => Promise<object>;
};
export const defineTool = <Input extends z.ZodObject>(tool: Tool<Input>) => tool;

/** Something the assistant can put right. The message goes to the assistant, only the code to the logs. */
export class ToolError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

export const bucketInput = z.string().trim().min(1).max(60).describe('Name or id of a bucket');
export const eurosInput = z.string().regex(eurosPattern).refine((value) => /[1-9]/.test(value), 'Must be more than zero')
  .describe('Amount in euros, not in cents, as a string with a dot before the cents: "1200" or "49.90"');

/** A bucket by id or by name, whatever the case. */
export function findBucket<B extends { id: string; name: string }>(buckets: B[], wanted: string): B {
  const byId = buckets.find((bucket) => bucket.id === wanted);
  if (byId) return byId;
  const key = wanted.toLocaleLowerCase('it-IT');
  const found = buckets.filter((bucket) => bucket.name.trim().toLocaleLowerCase('it-IT') === key);
  if (found.length === 1) return found[0]!;
  if (found.length > 1) throw new ToolError('BUCKET_AMBIGUOUS', `More than one bucket has this name. Use an id: ${found.map((bucket) => bucket.id).join(', ')}`);
  throw new ToolError('BUCKET_NOT_FOUND', `No such bucket. The buckets are: ${buckets.map((bucket) => bucket.name).join(', ') || 'none'}`);
}

/** Tenths of a percent as a percentage: 51n is 5.1. */
export const percentOf = (tenths: bigint | null) => (tenths === null ? null : Number(tenths) / 10);
