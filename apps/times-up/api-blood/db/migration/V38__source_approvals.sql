-- R24: short-lived, per-user record of background source feed approvals.
CREATE TABLE IF NOT EXISTS source_approvals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    source_id uuid NOT NULL,
    feed_id uuid NOT NULL,
    feed_url varchar(2048) NOT NULL,
    created boolean NOT NULL,
    approved_at timestamptz NOT NULL DEFAULT now(),
    undone_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_source_approvals_user ON source_approvals (user_id, approved_at DESC);
