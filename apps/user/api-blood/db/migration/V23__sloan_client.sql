-- Sloan OAuth client (renamed from stock-game). V7 seeded 'stock-game';
-- this migration moves the client and every redirect URI to the new
-- /sloan/ paths, then removes the old rows. Insert-then-delete keeps
-- any locally added redirect URIs (they are transformed, not dropped).

INSERT INTO oauth_clients (client_id) VALUES ('sloan')
ON CONFLICT (client_id) DO NOTHING;

INSERT INTO oauth_redirect_uris (client_id, redirect_uri)
SELECT 'sloan', replace(redirect_uri, '/stock-game/', '/sloan/')
FROM oauth_redirect_uris
WHERE client_id = 'stock-game'
ON CONFLICT DO NOTHING;

UPDATE oauth_refresh_tokens SET client_id = 'sloan' WHERE client_id = 'stock-game';

DELETE FROM oauth_redirect_uris WHERE client_id = 'stock-game';

DELETE FROM oauth_clients WHERE client_id = 'stock-game';
