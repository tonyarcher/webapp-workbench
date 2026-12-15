-- Q11 operator setting overrides. One row per registry key; absence means the
-- env value applies. updated_by references a user-api subject (different DB),
-- so no FK by design, same as connector_audit.user_id.
create table operator_settings (
    setting_key text primary key,
    value text not null,
    updated_by uuid not null,
    updated_at timestamptz not null default now()
);
