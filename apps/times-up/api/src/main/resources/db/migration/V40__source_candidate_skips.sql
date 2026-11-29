-- R17: persist source-candidate skip decisions made through consented MCP writes.
ALTER TABLE sources ADD COLUMN IF NOT EXISTS skipped_at timestamptz;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS skip_reason varchar(255);
CREATE INDEX IF NOT EXISTS idx_sources_skipped ON sources (skipped_at) WHERE skipped_at IS NOT NULL;
