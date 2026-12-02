-- V50: merge-history aliases so old cluster ids resolve after a merge.
create table if not exists topic_cluster_aliases (
    alias_id varchar(64) primary key,
    cluster_id varchar(64) not null references topic_clusters (id) on delete cascade,
    created_at timestamptz not null default now()
);
create index if not exists idx_topic_cluster_aliases_cluster on topic_cluster_aliases (cluster_id);
