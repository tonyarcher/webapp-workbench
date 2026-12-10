-- Create the Silo database on fresh postgres init.
-- Runs only when pgdata is first created. Existing volumes: Silo creates
-- the database itself via ensureDatabase on first boot (DATABASE_URL).
SELECT 'CREATE DATABASE silo' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'silo') \gexec
