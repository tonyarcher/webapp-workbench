-- V53: per-alert push channel. In-app inbox is always on for alerts; push can be toggled.
alter table saved_searches add column if not exists alert_push boolean not null default true;
