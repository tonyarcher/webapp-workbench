-- V77: covering indexes for the home section windows.
-- The lateral per-feed top-N selects id, title, hot and published_at. With
-- those columns included, the scan is index-only: V76's indexes still had to
-- visit the heap for every candidate, which dominated a prod home request.
drop index if exists idx_articles_feed_hot_id;
drop index if exists idx_articles_feed_pub_id;
create index if not exists idx_articles_feed_hot_cover
on articles (feed_id, hot desc, id) include (title, published_at);
create index if not exists idx_articles_feed_pub_cover
on articles (feed_id, published_at desc, id) include (title, hot);
