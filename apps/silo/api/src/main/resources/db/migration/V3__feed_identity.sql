-- Canonicalize feed URLs and merge duplicate feed rows (Silo #648).

UPDATE feeds SET xml_url = trim(xml_url) WHERE xml_url IS DISTINCT FROM trim(xml_url);

-- Lowercase scheme.
UPDATE feeds
SET xml_url = regexp_replace(xml_url, '^([A-Za-z][A-Za-z0-9+.-]*):', lower(substring(xml_url from '^([A-Za-z][A-Za-z0-9+.-]*):')))
WHERE xml_url ~ '^[A-Za-z][A-Za-z0-9+.-]*:';

-- Lowercase host (authority up to / ? #), preserving path/query case.
UPDATE feeds
SET xml_url = regexp_replace(xml_url, '://([^/?#]+)', '://' || lower(substring(xml_url from '://([^/?#]+)')))
WHERE xml_url ~ '://';

-- Drop default ports.
UPDATE feeds
SET xml_url = regexp_replace(xml_url, '^(https://[^/:?#]+):443(?=[/?#]|$)', '\1')
WHERE xml_url ~* '^https://[^/:?#]+:443([/?#]|$)';
UPDATE feeds
SET xml_url = regexp_replace(xml_url, '^(http://[^/:?#]+):80(?=[/?#]|$)', '\1')
WHERE xml_url ~* '^http://[^/:?#]+:80([/?#]|$)';

-- Remove trailing slash from non-root paths (preserve query/fragment).
UPDATE feeds
SET xml_url = regexp_replace(xml_url, '^(https?://[^/?#]+[^?#]*?)/+(\?[^#]*)?(#.*)?$', '\1\2\3')
WHERE xml_url ~* '^https?://[^/?#]+/.+/$' OR xml_url ~* '^https?://[^/?#]+/.+/[?#]';

-- Normalize bare root slash: https://example.com/ -> https://example.com
UPDATE feeds
SET xml_url = regexp_replace(xml_url, '^(https?://[^/?#]+)/+$', '\1')
WHERE xml_url ~* '^https?://[^/?#]+/+$';

WITH ranked AS (
    SELECT
        id,
        xml_url,
        ROW_NUMBER() OVER (PARTITION BY xml_url ORDER BY added_at ASC NULLS LAST, id ASC) AS rn,
        FIRST_VALUE(id) OVER (PARTITION BY xml_url ORDER BY added_at ASC NULLS LAST, id ASC) AS keep_id
    FROM feeds
),

dups AS (
    SELECT id, keep_id FROM ranked WHERE rn > 1
)

UPDATE articles a
SET feed_id = d.keep_id
FROM dups d
WHERE a.feed_id = d.id;

WITH ranked AS (
    SELECT
        id,
        ROW_NUMBER() OVER (PARTITION BY xml_url ORDER BY added_at ASC NULLS LAST, id ASC) AS rn
    FROM feeds
)

DELETE FROM feeds f
USING ranked r
WHERE f.id = r.id AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS feeds_xml_url_uidx ON feeds (xml_url);
