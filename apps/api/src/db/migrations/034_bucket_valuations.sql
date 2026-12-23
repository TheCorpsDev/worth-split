-- What an investment, a pension fund or a crypto wallet is worth, next to the
-- money paid in (the bucket balance). Information only: it never changes a
-- balance, a total or the ledger. One value per bucket and day. The balance at
-- that moment is kept too, so money moved later does not look like a gain or a
-- loss.
CREATE TABLE bucket_valuations (
  bucket_id uuid NOT NULL REFERENCES buckets(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  valued_on date NOT NULL,
  value_cents bigint NOT NULL CHECK (value_cents >= 0),
  balance_cents bigint NOT NULL CHECK (balance_cents >= 0),
  valued_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bucket_id, valued_on)
);
CREATE INDEX bucket_valuations_user_idx ON bucket_valuations(user_id);
