-- V80: corpus-derived entity index and dossiers (M2 Blood migration).
-- Recurring authors and headline topics are compiled from the reader's own
-- subscribed feeds. Mute/forget remain per-reader rows in entity_mutes (V58).
-- The provenance layer (V26) supplies entity links; no external NER or
-- knowledge base is contacted at request time.

create table if not exists entity_mentions (
    user_id uuid not null references users (id) on delete cascade,
    entity_key text not null,
    article_id text not null references articles (id) on delete cascade,
    mention_count integer not null default 1,
    primary key (user_id, entity_key, article_id)
);

create index if not exists idx_entity_mentions_user_entity
    on entity_mentions (user_id, entity_key);
create index if not exists idx_entity_mentions_article
    on entity_mentions (article_id);
