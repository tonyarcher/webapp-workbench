-- R22: tie imported source profiles to their resumable import batch.
ALTER TABLE sources ADD COLUMN IF NOT EXISTS batch_id uuid;
CREATE INDEX IF NOT EXISTS idx_sources_batch ON sources (batch_id);
