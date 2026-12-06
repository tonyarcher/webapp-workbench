-- V57: cached cluster primers (M3 backgrounders). One row per cluster;
-- member_count + last_seen_at version the cache against cluster growth.
create table if not exists cluster_primers (
    cluster_id text primary key,
    member_count integer not null default 0,
    last_seen_at timestamptz not null default now(),
    generated_at timestamptz not null default now(),
    body text not null default '[]'
);
