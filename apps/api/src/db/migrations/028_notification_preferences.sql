-- Opt-in e-mail reminders. Everything is off until the user turns it on.
-- stale_reminder_sent_at doubles as the start of the grace period: switching
-- the reminder on sets it to now, so the first mail comes 7 days later at the earliest.
ALTER TABLE user_settings
  ADD COLUMN notify_stale_reminder boolean NOT NULL DEFAULT false,
  ADD COLUMN stale_reminder_sent_at timestamptz;
