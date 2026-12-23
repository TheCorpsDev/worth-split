-- How the market value of a bucket is followed: typed by hand, from the prices
-- of its securities, or not at all (NULL). Changing it deletes nothing.
ALTER TABLE buckets ADD COLUMN value_tracking text CHECK (value_tracking IN ('manual','automatic'));
UPDATE buckets b SET value_tracking='manual' WHERE EXISTS(SELECT 1 FROM bucket_valuations v WHERE v.bucket_id=b.id);
UPDATE buckets b SET value_tracking='automatic' WHERE EXISTS(SELECT 1 FROM bucket_holdings h WHERE h.bucket_id=b.id);
