CREATE TABLE newsletter_addresses (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL UNIQUE REFERENCES users (id),
    token_hash text NOT NULL UNIQUE,
    enabled boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE newsletter_senders (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users (id),
    email text NOT NULL,
    display_name text,
    status text NOT NULL DEFAULT 'pending',
    first_seen_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, email)
);

-- No pending-mail table: unapproved senders' articles land in the shared
-- articles pool under a synthetic per-sender feed with no subscription,
-- so they are invisible until approval subscribes the user (see service).
