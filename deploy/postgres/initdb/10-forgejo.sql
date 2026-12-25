-- Create the Forgejo database on fresh postgres init.
-- Runs only when pgdata is first created. Existing volumes need the manual
-- CREATE DATABASE step in deploy/README.md.
SELECT 'CREATE DATABASE forgejo' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'forgejo') \gexec
