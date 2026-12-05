-- V54: Web Push subscriptions and delivery baselines (F3). Endpoints are
-- per-device push service URLs; keys are the browser subscription keys.
create table if not exists push_subscriptions (
    id uuid primary key,
    user_id uuid not null references users (id) on delete cascade,
    endpoint text not null,
    p256dh text not null,
    auth text not null,
    created_at timestamptz not null default now(),
    unique (user_id, endpoint)
);
create index if not exists push_subscriptions_user_idx
on push_subscriptions (user_id);

-- Last notified hit counts, so a scheduled dispatch only sends growth.
create table if not exists push_alert_state (
    id uuid primary key,
    user_id uuid not null references users (id) on delete cascade,
    alert_id uuid not null references saved_searches (id) on delete cascade,
    hit_count integer not null default 0,
    unique (user_id, alert_id)
);

create table if not exists push_cluster_state (
    id uuid primary key,
    user_id uuid not null references users (id) on delete cascade,
    cluster_id text not null,
    member_count integer not null default 0,
    unique (user_id, cluster_id)
);
