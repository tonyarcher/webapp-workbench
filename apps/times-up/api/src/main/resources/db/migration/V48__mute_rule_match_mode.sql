-- B1 richer mute matching: author/domain targets and plain/pattern mode.
ALTER TABLE mute_rules ADD COLUMN IF NOT EXISTS match_mode varchar(16) NOT NULL DEFAULT 'plain';
