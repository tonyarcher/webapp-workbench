-- R21: failed or empty publisher lookups wait before another attempt.
ALTER TABLE resolution_cache
ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz;
