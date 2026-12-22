-- A goal bucket can have an amount to reach and, optionally, a date to reach it
-- by. Both are plain targets: they never move money or block an operation.
ALTER TABLE buckets
  ADD COLUMN goal_target_cents bigint CHECK (goal_target_cents IS NULL OR goal_target_cents > 0),
  ADD COLUMN goal_date date;
