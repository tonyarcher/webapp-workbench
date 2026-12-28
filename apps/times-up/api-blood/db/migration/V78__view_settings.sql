-- V78: optional per-view settings rows (JSONB profile per view).
-- A missing row means "use the defaults", so readers left-join this table
-- without a required companion row. The document is validated by the API.
create table if not exists view_settings (
    user_id uuid not null references users (id) on delete cascade,
    view_kind varchar(32) not null,
    view_id varchar(128) not null default '',
    settings jsonb not null default '{}'::jsonb,
    version bigint not null default 1,
    updated_at timestamptz not null default now(),
    primary key (user_id, view_kind, view_id),
    constraint view_settings_size check (pg_column_size(settings) <= 16384)
);
-- The primary key already serves per-user lookups. No GIN index yet: nothing
-- queries inside the document, and an unused index is write cost only.
