CREATE TABLE weekly_picks_settings (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL UNIQUE REFERENCES users (id),
    slug text NOT NULL UNIQUE,
    enabled boolean NOT NULL DEFAULT false,
    next_build_at timestamptz
);

CREATE INDEX weekly_picks_due_idx ON weekly_picks_settings (enabled, next_build_at);
