-- R1: the same exported lists are idempotent per reader, not globally.
CREATE UNIQUE INDEX IF NOT EXISTS idx_import_batches_user_fingerprint
ON import_batches (user_id, fingerprint);
