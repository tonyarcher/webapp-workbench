-- R18: persist import input and chunk offsets so a restarted worker resumes exactly.
ALTER TABLE import_batches ADD COLUMN IF NOT EXISTS topics_text text NOT NULL DEFAULT '';
ALTER TABLE import_batches ADD COLUMN IF NOT EXISTS sources_text text NOT NULL DEFAULT '';
ALTER TABLE import_batches ADD COLUMN IF NOT EXISTS topic_offset integer NOT NULL DEFAULT 0;
ALTER TABLE import_batches ADD COLUMN IF NOT EXISTS source_offset integer NOT NULL DEFAULT 0;
