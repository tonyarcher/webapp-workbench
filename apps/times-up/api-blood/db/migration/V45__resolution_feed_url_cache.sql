-- R21: cache discovered feed URLs permanently beside the resolved publisher host.
ALTER TABLE resolution_cache ADD COLUMN IF NOT EXISTS feed_urls text;
