-- R22: persist each source candidate's retry due time across restarts.
ALTER TABLE sources ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_sources_resolution_due ON sources (resolved, next_attempt_at, created_at);
