-- V71: add foreign keys for reference columns created without them (V30-V67).
-- Every *_id column that points at a row in this database must be a real FK:
-- a plain @Column UUID/String field never creates one, and Hibernate
-- `ddl-auto: validate` does not check FKs, so FKs only exist when the Flyway
-- migration declares REFERENCES. Orphan rows are removed (or nulled for
-- nullable columns) before each constraint is added.
--
-- Intentionally NOT foreign keys (documented snapshots / polymorphic refs):
--   saved_articles.article_id/feed_id, board_entries.article_id/feed_id,
--   board_evidence_pins.article_id/evidence_id  (copies survive article/feed loss)
--   saved_searches.scope_id                     (feed OR folder, by scope_kind)
--   feeds/articles.connector_id                 (external connector label, not a row)

-- board_id on published_pages/webhooks was varchar(255) holding a UUID string.
-- Normalize: drop non-UUID and dangling values, then retype to uuid.
update published_pages set board_id = null
where
    board_id is not null
    and board_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
update published_pages set board_id = null
where board_id is not null and board_id::uuid not in (select id from boards);
alter table published_pages alter column board_id type uuid using board_id::uuid;

update webhooks set board_id = null
where
    board_id is not null
    and board_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
update webhooks set board_id = null
where board_id is not null and board_id::uuid not in (select id from boards);
alter table webhooks alter column board_id type uuid using board_id::uuid;

-- Align cluster/article reference columns with their target PK types.
-- Purge first: both cluster columns are unconstrained text, so a value over
-- 64 chars would abort the narrowing ALTER below.
delete from push_cluster_state where length(cluster_id) > 64 or cluster_id not in (select id from topic_clusters);
delete from cluster_primers where length(cluster_id) > 64 or cluster_id not in (select id from topic_clusters);
alter table push_cluster_state alter column cluster_id type varchar(64) using cluster_id::varchar(64);
alter table cluster_primers alter column cluster_id type varchar(64) using cluster_id::varchar(64);
alter table article_highlights alter column article_id type text using article_id::text;

-- Remove rows whose user no longer exists (all user-owned tables below).
delete from interests where user_id not in (select id from users);
delete from mute_rules where user_id not in (select id from users);
delete from mute_rule_state where user_id not in (select id from users);
delete from import_batches where user_id not in (select id from users);
delete from sources where user_id not in (select id from users);
delete from source_approvals where user_id not in (select id from users);
delete from interest_action_log where user_id not in (select id from users);
delete from user_settings where user_id not in (select id from users);
delete from push_cluster_state where user_id not in (select id from users);
delete from user_notes where user_id not in (select id from users);
delete from article_highlights where user_id not in (select id from users);
delete from published_pages where user_id not in (select id from users);
delete from briefing_deliveries where user_id not in (select id from users);
delete from webhooks where user_id not in (select id from users);

-- Null out dangling nullable references; delete rows with dangling required ones.
update interests set feed_id = null where feed_id is not null and feed_id not in (select id from feeds);
update sources set feed_id = null where feed_id is not null and feed_id not in (select id from feeds);
update sources set batch_id = null where batch_id is not null and batch_id not in (select id from import_batches);
update briefing_deliveries set edition_id = null
where edition_id is not null and edition_id not in (select id from editions);
delete from source_approvals where source_id not in (select id from sources);
delete from source_approvals where feed_id not in (select id from feeds);
delete from push_cluster_state where cluster_id not in (select id from topic_clusters);
delete from cluster_primers where cluster_id not in (select id from topic_clusters);
delete from user_notes where article_id not in (select id from articles);
delete from article_highlights where article_id not in (select id from articles);

alter table interests add constraint fk_interests_user
foreign key (user_id) references users (id) on delete cascade;
alter table interests add constraint fk_interests_feed
foreign key (feed_id) references feeds (id) on delete set null;
alter table mute_rules add constraint fk_mute_rules_user
foreign key (user_id) references users (id) on delete cascade;
alter table mute_rule_state add constraint fk_mute_rule_state_user
foreign key (user_id) references users (id) on delete cascade;
alter table import_batches add constraint fk_import_batches_user
foreign key (user_id) references users (id) on delete cascade;
alter table sources add constraint fk_sources_user
foreign key (user_id) references users (id) on delete cascade;
alter table sources add constraint fk_sources_feed
foreign key (feed_id) references feeds (id) on delete set null;
alter table sources add constraint fk_sources_batch
foreign key (batch_id) references import_batches (id) on delete set null;
alter table source_approvals add constraint fk_source_approvals_user
foreign key (user_id) references users (id) on delete cascade;
alter table source_approvals add constraint fk_source_approvals_source
foreign key (source_id) references sources (id) on delete cascade;
alter table source_approvals add constraint fk_source_approvals_feed
foreign key (feed_id) references feeds (id) on delete cascade;
alter table interest_action_log add constraint fk_interest_action_log_user
foreign key (user_id) references users (id) on delete cascade;
alter table user_settings add constraint fk_user_settings_user
foreign key (user_id) references users (id) on delete cascade;
alter table push_cluster_state add constraint fk_push_cluster_state_user
foreign key (user_id) references users (id) on delete cascade;
alter table push_cluster_state add constraint fk_push_cluster_state_cluster
foreign key (cluster_id) references topic_clusters (id) on delete cascade;
alter table cluster_primers add constraint fk_cluster_primers_cluster
foreign key (cluster_id) references topic_clusters (id) on delete cascade;
alter table user_notes add constraint fk_user_notes_user
foreign key (user_id) references users (id) on delete cascade;
alter table user_notes add constraint fk_user_notes_article
foreign key (article_id) references articles (id) on delete cascade;
alter table article_highlights add constraint fk_article_highlights_user
foreign key (user_id) references users (id) on delete cascade;
alter table article_highlights add constraint fk_article_highlights_article
foreign key (article_id) references articles (id) on delete cascade;
alter table published_pages add constraint fk_published_pages_user
foreign key (user_id) references users (id) on delete cascade;
alter table published_pages add constraint fk_published_pages_board
foreign key (board_id) references boards (id) on delete set null;
alter table briefing_deliveries add constraint fk_briefing_deliveries_user
foreign key (user_id) references users (id) on delete cascade;
alter table briefing_deliveries add constraint fk_briefing_deliveries_edition
foreign key (edition_id) references editions (id) on delete set null;
alter table webhooks add constraint fk_webhooks_user
foreign key (user_id) references users (id) on delete cascade;
alter table webhooks add constraint fk_webhooks_board
foreign key (board_id) references boards (id) on delete set null;

create index if not exists idx_interests_feed on interests (feed_id);
create index if not exists idx_sources_feed on sources (feed_id);
create index if not exists idx_briefing_deliveries_edition on briefing_deliveries (edition_id);
