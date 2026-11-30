-- R19: preserve client rule ids and add optimistic per-user sync versions.
ALTER TABLE mute_rules ADD COLUMN IF NOT EXISTS client_id varchar(100);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mute_rules_user_client ON mute_rules (user_id, client_id) WHERE client_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS mute_rule_state (
    user_id uuid PRIMARY KEY,
    version bigint NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now()
);
