-- D1 public per-board sharing: unguessable per-board token, null = not shared.
ALTER TABLE boards ADD COLUMN IF NOT EXISTS share_token varchar(64);
CREATE UNIQUE INDEX IF NOT EXISTS boards_share_token_idx ON boards (share_token);
