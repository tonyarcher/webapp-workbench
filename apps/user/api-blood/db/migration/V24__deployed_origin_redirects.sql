-- Add the deployed gateway origin to clients that only had localhost rows.
-- Exact redirect_uri matching is required by /oauth/authorize; without these
-- rows, browser sign-in on https://thinkpad.lan fails with 400.
INSERT INTO oauth_redirect_uris (client_id, redirect_uri) VALUES
    ('user-web', 'https://thinkpad.lan/auth/'),
    ('fitness', 'https://thinkpad.lan/fitness/'),
    ('grafana', 'https://thinkpad.lan/logs/login/generic_oauth')
ON CONFLICT (client_id, redirect_uri) DO NOTHING;
