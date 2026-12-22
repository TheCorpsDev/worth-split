-- A bucket can ask for one more confirmation before money leaves it (a
-- subtraction, a transfer out, a lower balance in a rebalance). It is a brake
-- against slips, enforced by the app screens and not by the server, so a flag
-- and nothing else: balances, totals and the ledger do not change. Existing
-- buckets stay unprotected.
ALTER TABLE buckets
  ADD COLUMN withdrawal_protected boolean NOT NULL DEFAULT false;
