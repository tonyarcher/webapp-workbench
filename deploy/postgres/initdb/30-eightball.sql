-- Create the Eightball database on fresh postgres init.
-- Runs only when pgdata is first created. Existing volumes: Eightball API
-- creates the database itself via ensureDatabase on first boot (DATABASE_URL).
SELECT 'CREATE DATABASE eightball' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'eightball') \gexec
