-- V55: per-article user notes synced across devices (H4). One row per
-- (user, article); last write wins on updated_at.
create table if not exists user_notes (
    id uuid primary key,
    user_id uuid not null references users (id) on delete cascade,
    article_id text not null,
    body text not null default '',
    updated_at timestamptz not null default now(),
    unique (user_id, article_id)
);
create index if not exists user_notes_user_updated_idx
on user_notes (user_id, updated_at desc);
