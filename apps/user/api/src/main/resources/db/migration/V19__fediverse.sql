-- Fediverse login (Mastodon-compatible). No fediverse token is stored; only a
-- stable identity link and short-lived in-flight state.

CREATE TABLE fediverse_identities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    host text NOT NULL,
    remote_account_id text NOT NULL,
    acct text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT fediverse_identities_host_remote_key UNIQUE (host, remote_account_id)
);

-- `state_hash` is sha256(state); the per-login app `client_secret` lives here
-- only for the flow window and is removed when the callback is taken.
CREATE TABLE fediverse_pending (
    state_hash text PRIMARY KEY,
    host text NOT NULL,
    client_id text NOT NULL,
    client_secret text NOT NULL,
    return_path text,
    expires_at timestamptz NOT NULL
);

CREATE INDEX fediverse_pending_expires_at_idx ON fediverse_pending (expires_at);
