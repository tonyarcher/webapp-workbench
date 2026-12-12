-- Create the GoToSocial mirror database on fresh postgres init.
-- Runs only when pgdata is first created. Existing volumes: create it once
-- with CREATE DATABASE gotosocial (see the B3 mirror setup).
SELECT 'CREATE DATABASE gotosocial' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'gotosocial') \gexec
