/** Bucket types, in the order the editor shows them. Mirrors the `bucket_type` enum. */
export const BUCKET_TYPES = ['spending', 'saving', 'goal', 'investment', 'pension', 'cash', 'other'] as const;
export type BucketType = (typeof BUCKET_TYPES)[number];
