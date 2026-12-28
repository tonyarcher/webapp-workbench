-- V70: operator pause flag for scheduled polling (Q5). Paused feeds are
-- excluded from due selection; forced/manual refetch still runs.
ALTER TABLE feed_sync ADD COLUMN IF NOT EXISTS paused boolean NOT NULL DEFAULT false;
