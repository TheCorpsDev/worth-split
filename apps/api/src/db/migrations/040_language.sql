-- La lingua dell'app e delle email. La colonna c'è dall'inizio ma finora nessuno
-- la leggeva: chi ha già un account resta in italiano finché non cambia.
UPDATE user_settings SET locale = 'it-IT' WHERE locale NOT IN ('it-IT', 'en-GB');
ALTER TABLE user_settings ADD CONSTRAINT user_settings_locale_check CHECK (locale IN ('it-IT', 'en-GB'));
