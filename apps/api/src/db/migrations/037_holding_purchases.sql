-- last_purchase_cents: how the latest purchase was split, offered again next time.
-- cashback_cents: shares received as cashback, so worth something but never paid.
ALTER TABLE bucket_holdings
  ADD COLUMN last_purchase_cents bigint CHECK (last_purchase_cents > 0),
  ADD COLUMN cashback_cents bigint NOT NULL DEFAULT 0 CHECK (cashback_cents >= 0);
