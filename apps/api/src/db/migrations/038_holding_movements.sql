-- What happened to the securities of a bucket: purchases, cashback, corrections.
-- Never rewritten. For each security the quantities add up to the shares held and
-- the amounts, cashback apart, to its cost. They never touch the bucket balance.
CREATE TABLE holding_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id uuid NOT NULL REFERENCES buckets(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('added', 'purchase', 'cashback', 'edited', 'removed')),
  isin text NOT NULL CHECK (isin ~ '^[A-Z]{2}[A-Z0-9]{9}[0-9]$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  quantity numeric(20,8) NOT NULL,
  amount_cents bigint NOT NULL,
  -- The price the shares were counted at, when it was known.
  price_eur numeric(20,8) CHECK (price_eur > 0),
  -- The lines of one purchase share the same instant.
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX holding_movements_bucket_idx ON holding_movements(bucket_id, created_at DESC);
CREATE INDEX holding_movements_user_idx ON holding_movements(user_id);

-- Securities already there start from what they are now.
INSERT INTO holding_movements(bucket_id, user_id, kind, isin, name, quantity, amount_cents, created_at)
SELECT bucket_id, user_id, 'added', isin, name, quantity, cost_cents, created_at FROM bucket_holdings;
