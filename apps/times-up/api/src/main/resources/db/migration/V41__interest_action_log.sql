-- R18: redacted, user-visible history of resolution and promotion runs.
CREATE TABLE IF NOT EXISTS interest_action_log (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    kind varchar(16) NOT NULL,
    state varchar(16) NOT NULL,
    processed integer NOT NULL,
    total integer NOT NULL,
    duration_ms bigint NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_interest_action_user_created ON interest_action_log (user_id, created_at DESC);
