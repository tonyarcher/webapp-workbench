-- Create the Lemmy mirror database on fresh postgres init.
-- Runs only when pgdata is first created. Existing volumes: create it once
-- with CREATE DATABASE lemmy (see the B3 mirror notes).
SELECT 'CREATE DATABASE lemmy' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'lemmy') \gexec
