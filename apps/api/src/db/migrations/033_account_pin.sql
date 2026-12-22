-- The app PIN belongs to the account and is asked on every device. It only
-- covers the screen: a valid session is still what gives access to the data.
ALTER TABLE users
  ADD COLUMN pin_hash text,
  -- Set the first time a PIN is chosen and kept when it is turned off, so an old
  -- PIN left on a device cannot bring back one the user removed.
  ADD COLUMN pin_updated_at timestamptz,
  ADD CONSTRAINT users_pin_dated CHECK (pin_hash IS NULL OR pin_updated_at IS NOT NULL);

-- Mistakes count per session: too many close that one, without locking the
-- account on the other devices. A new session costs the password.
ALTER TABLE sessions
  ADD COLUMN pin_failures smallint NOT NULL DEFAULT 0,
  ADD COLUMN pin_wait_until timestamptz;
