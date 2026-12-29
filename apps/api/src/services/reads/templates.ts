import type { ReadDb } from './db.js';

export type TemplateItem = {
  bucketId: string;
  bucketName: string;
  amountCents: string | null;
  percentageBasisPoints: number | null;
  receivesRemainder: boolean;
  sortOrder: number;
};
export type DistributionTemplate = { id: string; name: string; mode: 'fixed' | 'percentage'; createdAt: Date; items: TemplateItem[] };

export async function readTemplates(db: ReadDb, userId: string): Promise<DistributionTemplate[]> {
  const result = await db.query<DistributionTemplate>(
    `SELECT t.id,t.name,t.allocation_mode AS "mode",t.created_at AS "createdAt", COALESCE(json_agg(json_build_object(
      'bucketId',i.bucket_id,'bucketName',b.name,'amountCents',i.amount_cents::text,'percentageBasisPoints',i.percentage_basis_points,'receivesRemainder',i.receives_remainder,'sortOrder',i.sort_order
    ) ORDER BY i.sort_order) FILTER (WHERE i.id IS NOT NULL),'[]') AS items
    FROM templates t LEFT JOIN template_items i ON i.template_id=t.id LEFT JOIN buckets b ON b.id=i.bucket_id
    WHERE t.user_id=$1 GROUP BY t.id ORDER BY t.created_at`, [userId],
  );
  return result.rows;
}
