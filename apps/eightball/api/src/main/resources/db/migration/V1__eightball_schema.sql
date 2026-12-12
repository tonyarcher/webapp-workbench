CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    label text NOT NULL DEFAULT 'local',
    created_at timestamptz NOT NULL DEFAULT now(),
    subject text NOT NULL,
    username text,
    last_seen_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_subject ON users (subject);

CREATE TABLE IF NOT EXISTS user_settings (
    user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    settings_json text NOT NULL,
    updated_at timestamptz NOT NULL
);
