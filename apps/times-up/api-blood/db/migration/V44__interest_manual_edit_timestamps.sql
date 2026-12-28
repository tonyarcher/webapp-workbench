-- R16: preserve manual interest edits when portable reports are re-imported.
ALTER TABLE interests ADD COLUMN IF NOT EXISTS edited_at timestamptz;
