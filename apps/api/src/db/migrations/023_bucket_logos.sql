-- Optional logo of a bucket (for example the bank that holds the money),
-- already cropped and resized by the client. Same rules as the profile photo:
-- raster formats only (no SVG, which could carry scripts), and a small cap so
-- a row stays light and a backup with many logos stays well under the request
-- body limit. The columns are nullable and unused by old clients.
ALTER TABLE buckets
  ADD COLUMN logo bytea,
  ADD COLUMN logo_mime text CHECK (logo_mime IN ('image/jpeg','image/png','image/webp')),
  ADD COLUMN logo_updated_at timestamptz,
  ADD CONSTRAINT buckets_logo_complete CHECK (
    (logo IS NULL) = (logo_mime IS NULL) AND (logo IS NULL) = (logo_updated_at IS NULL)
  ),
  ADD CONSTRAINT buckets_logo_size CHECK (logo IS NULL OR octet_length(logo) BETWEEN 1 AND 65536);
