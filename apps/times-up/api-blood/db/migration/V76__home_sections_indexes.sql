-- V76: supporting indexes for the aggregate home sections query.
-- One window query ranks a bounded candidate set per folder, so each feed
-- needs an ordered index per sort and folders need their display order.
create index if not exists idx_articles_feed_hot_id on articles (feed_id, hot desc, id);
-- The old (feed_id, published_at) index is replaced by the same prefix plus
-- the id tiebreaker the window order uses.
drop index if exists idx_articles_feed_pub;
create index if not exists idx_articles_feed_pub_id on articles (feed_id, published_at desc, id);
create index if not exists idx_folders_user_sort on folders (user_id, sort_order, id);
