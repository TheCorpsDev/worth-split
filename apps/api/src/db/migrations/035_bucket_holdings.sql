-- Securities held in a bucket, so its market value can follow the exchange.
-- quantity is fractional (savings plans buy parts of a share); cost_cents is
-- the money put into that security and never touches the bucket balance.
CREATE TABLE bucket_holdings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id uuid NOT NULL REFERENCES buckets(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  isin text NOT NULL CHECK (isin ~ '^[A-Z]{2}[A-Z0-9]{9}[0-9]$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  quantity numeric(20,8) NOT NULL CHECK (quantity > 0),
  cost_cents bigint NOT NULL CHECK (cost_cents >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bucket_id, isin)
);
CREATE INDEX bucket_holdings_user_idx ON bucket_holdings(user_id);
CREATE INDEX bucket_holdings_isin_idx ON bucket_holdings(isin);

-- Latest public price of each security, in euro. Shared by every account and
-- fetched again when missing: not user data, so it stays out of backups.
CREATE TABLE instrument_prices (
  isin text PRIMARY KEY,
  symbol text,
  name text,
  price_eur numeric(20,8) NOT NULL CHECK (price_eur > 0),
  priced_at timestamptz NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now()
);
