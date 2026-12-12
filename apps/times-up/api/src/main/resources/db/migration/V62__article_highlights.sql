CREATE TABLE article_highlights (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    article_id VARCHAR(512) NOT NULL,
    quote TEXT NOT NULL,
    prefix VARCHAR(128),
    suffix VARCHAR(128),
    color VARCHAR(16) NOT NULL,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_article_highlights_user_article ON article_highlights (user_id, article_id, created_at);
