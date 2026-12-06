-- R1 cleanup: imports written before source profiles existed left SOURCE
-- interests without a resolvable source row. Keep the weighted interest for
-- ranking and backfill the full source profile used by resolution/health.
INSERT INTO
    sources (
        user_id,
        label,
        key,
        host,
        feed_id,
        resolved,
        validated,
        confidence,
        last_checked_at,
        created_at
    )
SELECT
    i.user_id,
    i.label,
    i.key,
    NULL,
    NULL,
    false,
    false,
    0.0,
    NULL,
    i.created_at
FROM interests i
WHERE i.kind = 'SOURCE'
ON CONFLICT (user_id, key) DO UPDATE
    SET label = EXCLUDED.label;
