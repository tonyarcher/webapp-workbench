-- Gateway umbrella preferences owned by identity: the apps launcher filter
-- text and pinned app ids. Pinned ids are catalog slugs ([a-z0-9-]), stored
-- comma-joined; the store validates them before every write.
create table user_profile_meta (
    user_id uuid primary key references users (id) on delete cascade,
    apps_filter text not null default '',
    apps_pinned text not null default '',
    updated_at timestamptz not null default now()
);
