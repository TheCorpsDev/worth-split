/** Latest valuation of bucket `b` as JSON, or null; `investedCents` is the money put into its securities, null when the value is typed by hand. A bucket
 * that follows prices has no value until it has a security. */
export const marketValueColumnB = `(
  SELECT json_build_object('valueCents',v.value_cents::text,'balanceCents',v.balance_cents::text,'valuedOn',to_char(v.valued_on,'YYYY-MM-DD'),
    'investedCents',CASE WHEN b.value_tracking='automatic' THEN (SELECT SUM(h.cost_cents)::text FROM bucket_holdings h WHERE h.bucket_id=b.id) END)
  FROM bucket_valuations v WHERE v.bucket_id=b.id
    AND (b.value_tracking='manual' OR (b.value_tracking='automatic' AND EXISTS(SELECT 1 FROM bucket_holdings h WHERE h.bucket_id=b.id)))
  ORDER BY v.valued_on DESC LIMIT 1
) AS "marketValue"`;
