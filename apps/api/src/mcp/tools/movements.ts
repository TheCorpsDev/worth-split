import { z } from 'zod';
import { daySchema } from '../../http/validation.js';
import { findMovements, MOVEMENT_PURPOSES, movementTotals, readBucketNames, type MovementTotals } from '../../services/reads/movements.js';
import { bucketInput, defineTool, findBucket, ToolError, type ToolContext } from '../kit.js';
import { movementView } from '../views.js';

function totalsView({ money }: ToolContext, row: MovementTotals, oneBucket: boolean) {
  const { count, addedCents, removedCents } = row;
  const net = BigInt(addedCents) - BigInt(removedCents);
  if (row.purpose === 'planned_payment') return { count, paid: money(removedCents), correctedOrCancelled: money(addedCents), netPaid: money(-net) };
  // Money leaves one bucket and enters another: it is counted once.
  if (row.purpose === 'transfer' && !oneBucket) return { count, moved: money(addedCents) };
  return { count, added: money(addedCents), removed: money(removedCents), net: money(net) };
}

export const searchMovements = defineTool({
  name: 'search_movements',
  description: 'Movements by period, bucket, kind and text (note or bucket name), newest first, with totals by kind of everything that matches, not only of the page. '
    + 'With a bucket the totals count only that bucket. WorthSplit does not tell income from spending: a manual_adjustment can be a purchase, income or a plain correction, so say so and do not call its total spending. '
    + 'Payments of a planned expense deleted for good also show up as manual adjustments.',
  input: z.strictObject({
    from: daySchema.optional().describe('First day, as YYYY-MM-DD, included'),
    to: daySchema.optional().describe('Last day, as YYYY-MM-DD, included'),
    bucket: bucketInput.optional().describe('Name or id of a bucket, archived ones included'),
    kind: z.enum(MOVEMENT_PURPOSES).optional().describe('A distribution adds new money to the buckets, a transfer moves it between two, a rebalance corrects several at once'),
    text: z.string().trim().min(1).max(100).optional(),
    limit: z.number().int().min(1).max(50).default(20),
    offset: z.number().int().min(0).max(10_000).default(0),
  }),
  run: async (context, input) => {
    const { db, userId } = context;
    if (input.from && input.to && input.from > input.to) throw new ToolError('INVALID_PERIOD', '"from" comes after "to"');
    const bucket = input.bucket === undefined ? null : findBucket(await readBucketNames(db, userId), input.bucket);
    const search = { bucketId: bucket?.id, purpose: input.kind, text: input.text, from: input.from, to: input.to };
    const { movements, hasMore } = await findMovements(db, userId, search, { limit: input.limit, offset: input.offset });
    const totals = await movementTotals(db, userId, search);
    return {
      bucket: bucket && { name: bucket.name, archived: bucket.archived }, matching: totals.reduce((sum, row) => sum + row.count, 0),
      totals: Object.fromEntries(totals.map((row) => [row.purpose, totalsView(context, row, bucket !== null)])),
      movements: movements.map((movement) => movementView(context, movement)), hasMore,
    };
  },
});
