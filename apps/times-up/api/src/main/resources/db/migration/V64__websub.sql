CREATE TABLE websub_subscriptions (
    feed_id UUID PRIMARY KEY REFERENCES feeds (id) ON DELETE CASCADE,
    hub_url TEXT NOT NULL,
    topic_url TEXT NOT NULL,
    secret TEXT NOT NULL,
    lease_expires_at TIMESTAMPTZ,
    status TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_websub_subscriptions_due ON websub_subscriptions (status, lease_expires_at);
