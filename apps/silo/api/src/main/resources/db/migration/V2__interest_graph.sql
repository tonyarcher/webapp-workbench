-- Hard per-user interest graph plus optional soft source references.
-- Interest rows are authoritative Silo rows. Source refs are logical
-- pointers only: source_id is text because it may name a Times Up UUID,
-- a federated ap_id, or another broker-local id.
CREATE TABLE IF NOT EXISTS interest_nodes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    kind varchar(32) NOT NULL,
    key varchar(255) NOT NULL,
    label varchar(255) NOT NULL DEFAULT '',
    weight double precision NOT NULL DEFAULT 1.0,
    origin varchar(64) NOT NULL DEFAULT 'import',
    enabled boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, kind, key)
);
CREATE INDEX IF NOT EXISTS interest_nodes_user_enabled_idx ON interest_nodes (user_id, enabled, weight DESC);

CREATE TABLE IF NOT EXISTS interest_signals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    kind varchar(32) NOT NULL,
    key varchar(255) NOT NULL,
    action varchar(64) NOT NULL,
    detail varchar(200),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS interest_signals_user_key_created_idx ON interest_signals (user_id, kind, key, created_at DESC);

CREATE TABLE IF NOT EXISTS interest_mutes (
    user_id uuid NOT NULL,
    muted_key varchar(255) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, muted_key)
);

CREATE TABLE IF NOT EXISTS source_refs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    interest_kind varchar(32),
    interest_key varchar(255),
    source_kind varchar(64) NOT NULL,
    source_id varchar(512) NOT NULL,
    url text,
    title text NOT NULL DEFAULT '',
    published_at timestamptz,
    score double precision,
    reason varchar(512),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, source_kind, source_id, interest_kind, interest_key)
);
CREATE INDEX IF NOT EXISTS source_refs_user_published_idx ON source_refs (user_id, published_at DESC);

CREATE TABLE IF NOT EXISTS interest_contexts (
    user_id uuid PRIMARY KEY,
    built_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now()
);
