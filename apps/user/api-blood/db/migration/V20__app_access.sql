-- Per-app access grants. A row says this user may use this app at this role.
-- The gateway asks /me/access before serving a login-protected app (schema
-- docs today); the accounts UI manages rows via /admin/app-access. Grants are
-- data, not code: adding an app means inserting rows, never a deploy.
CREATE TABLE app_access (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    app text NOT NULL,
    role text NOT NULL DEFAULT 'viewer',
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, app)
);
