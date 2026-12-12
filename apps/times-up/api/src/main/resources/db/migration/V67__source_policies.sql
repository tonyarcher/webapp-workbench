CREATE TABLE source_policies (
    user_id uuid PRIMARY KEY REFERENCES users (id),
    denied_hosts text NOT NULL DEFAULT '',
    allowed_hosts text NOT NULL DEFAULT '',
    paused_kinds text NOT NULL DEFAULT ''
);

CREATE TABLE connector_audit (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users (id),
    action text NOT NULL,
    detail text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX connector_audit_user_created_idx ON connector_audit (user_id, created_at DESC);
