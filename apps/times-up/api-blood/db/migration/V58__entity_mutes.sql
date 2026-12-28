-- V58: per-reader entity dossier suppressions (M2). Mute hides an entity
-- from the index; forget additionally makes its dossier page unavailable.
create table if not exists entity_mutes (
    user_id uuid not null references users (id) on delete cascade,
    entity_key text not null,
    forgotten boolean not null default false,
    created_at timestamptz not null default now(),
    primary key (user_id, entity_key)
);
