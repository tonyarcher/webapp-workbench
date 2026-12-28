CREATE TABLE IF NOT EXISTS feeds (
    id uuid PRIMARY KEY,
    xml_url text NOT NULL,
    site_url text,
    title text NOT NULL DEFAULT '',
    icon text,
    added_at timestamptz NOT NULL DEFAULT now(),
    source_kind text NOT NULL DEFAULT 'rss',
    page_url text
);

CREATE TABLE IF NOT EXISTS articles (
    id text PRIMARY KEY,
    feed_id uuid NOT NULL REFERENCES feeds (id),
    guid text NOT NULL DEFAULT '',
    title text NOT NULL DEFAULT '',
    link text,
    norm_link text,
    domain text,
    author text,
    summary text,
    excerpt text,
    image text,
    source_kind text,
    canonical_url text,
    source_url text,
    comments integer,
    published_at timestamptz NOT NULL DEFAULT now(),
    fetched_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS articles_feed_published_idx ON articles (feed_id, published_at DESC);
