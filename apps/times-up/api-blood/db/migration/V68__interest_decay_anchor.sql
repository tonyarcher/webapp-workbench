-- V68: anchor for scheduled weight decay (R10). Null means decay from
-- last_hit_at/created_at, matching pre-scheduler behavior.
ALTER TABLE interests ADD COLUMN IF NOT EXISTS last_decayed_at timestamptz;
