CREATE TABLE published_pages (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    slug VARCHAR(64) NOT NULL UNIQUE,
    title VARCHAR(300) NOT NULL,
    html TEXT NOT NULL,
    board_id VARCHAR(255),
    token_hash VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
