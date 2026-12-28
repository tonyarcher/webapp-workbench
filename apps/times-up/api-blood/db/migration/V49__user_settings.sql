-- Account-owned UI settings synced across a reader's devices (Feedly-style:
-- the server is the meeting point, localStorage the fast cache). Values are
-- canonical JSON text; the allowlist and size cap live in SettingsSupport.
-- IF NOT EXISTS because a V47 file with this table was applied in production
-- before it reached version control; this heals fresh databases without
-- breaking the deployed one.
CREATE TABLE IF NOT EXISTS user_settings (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    setting_key varchar(255) NOT NULL,
    value text NOT NULL,
    updated_at timestamptz NOT NULL,
    UNIQUE (user_id, setting_key)
);
CREATE INDEX IF NOT EXISTS idx_user_settings_user ON user_settings (user_id);
