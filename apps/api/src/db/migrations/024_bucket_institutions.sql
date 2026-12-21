-- Where the money of a bucket is kept: the institution (bank, post office,
-- broker…), the kind of product and a short reference such as the last digits
-- of the account. All optional and free text, so older clients and existing
-- buckets are unaffected. Buckets that share the same institution name are
-- grouped for the reconciliation view.
ALTER TABLE buckets
  ADD COLUMN institution text CHECK (institution IS NULL OR char_length(institution) BETWEEN 1 AND 60),
  ADD COLUMN product_type text CHECK (product_type IN (
    'current_account','savings_account','deposit_account','postal_savings','investment_account','prepaid_card','cash','other'
  )),
  ADD COLUMN account_reference text CHECK (account_reference IS NULL OR char_length(account_reference) BETWEEN 1 AND 40);
CREATE INDEX buckets_user_institution_idx ON buckets(user_id, institution) WHERE archived_at IS NULL AND institution IS NOT NULL;

-- Balance actually read in the institution's own app or statement, used only
-- to compare against the sum of its buckets. It never changes a bucket
-- balance and creates no operation.
CREATE TABLE institution_checks (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  institution text NOT NULL CHECK (char_length(institution) BETWEEN 1 AND 60),
  actual_balance_cents bigint NOT NULL CHECK (actual_balance_cents >= 0),
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, institution)
);
