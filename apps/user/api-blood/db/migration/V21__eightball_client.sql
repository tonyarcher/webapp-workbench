-- Eightball OAuth client (S8 workbench sign-in). Same seed pattern as V7/V16:
-- production adds rows, not code. Redirect URIs are exact-matched by user-api,
-- so every origin the deployed/dev app can complete the flow on gets a row:
-- gateway path origins, the Vite dev origin (base './' resolves to the origin
-- root), the deployed gateway host, and the asset origin.
INSERT INTO oauth_clients (client_id) VALUES
    ('eightball')
ON CONFLICT (client_id) DO NOTHING;

INSERT INTO oauth_redirect_uris (client_id, redirect_uri) VALUES
    ('eightball', 'http://localhost/eightball/'),
    ('eightball', 'http://127.0.0.1/eightball/'),
    ('eightball', 'http://localhost:5173/'),
    ('eightball', 'http://127.0.0.1:5173/'),
    ('eightball', 'https://thinkpad.lan/eightball/'),
    ('eightball', 'https://assets.10.0.0.63.nip.io/eightball/')
ON CONFLICT DO NOTHING;
