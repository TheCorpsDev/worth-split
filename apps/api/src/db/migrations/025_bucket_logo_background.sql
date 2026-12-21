-- Background of the tile a bucket logo is drawn on. Logos come in every shade
-- (white ones made for dark screens, black ones for light screens), so the
-- user can choose: 'auto' (the app picks from the image), 'white', 'black' or
-- 'color' (the bucket colour). Existing buckets keep the automatic choice.
ALTER TABLE buckets
  ADD COLUMN logo_background text NOT NULL DEFAULT 'auto'
    CHECK (logo_background IN ('auto','white','black','color'));
