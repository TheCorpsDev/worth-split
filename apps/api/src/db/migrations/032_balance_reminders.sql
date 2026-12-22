-- "Remember to update this bucket": an optional calendar per bucket, for money
-- that moves on its own schedule (a pension fund paid in every three months).
-- Occurrences are start + k * months, so updating late does not shift them.
ALTER TABLE buckets
  ADD COLUMN update_reminder_months smallint CHECK (update_reminder_months IN (1,2,3,6,12)),
  ADD COLUMN update_reminder_start_on date,
  -- Last time the user corrected the balance or confirmed it was already right.
  ADD COLUMN balance_confirmed_at timestamptz,
  -- Delivery state: the occurrence already announced by e-mail. Not user data, left out of backups.
  ADD COLUMN update_reminder_notified_on date,
  ADD CONSTRAINT buckets_update_reminder_complete
    CHECK ((update_reminder_months IS NULL) = (update_reminder_start_on IS NULL));

ALTER TABLE buckets
  DROP CONSTRAINT buckets_product_type_check,
  ADD CONSTRAINT buckets_product_type_check CHECK (product_type IN (
    'current_account','savings_account','deposit_account','postal_savings','investment_account','pension_fund','prepaid_card','cash','other'
  ));

-- On by default: nothing is sent until the user sets a calendar on a bucket,
-- which is already an explicit choice. This switch only mutes the e-mails.
ALTER TABLE user_settings ADD COLUMN notify_balance_reminder boolean NOT NULL DEFAULT true;
