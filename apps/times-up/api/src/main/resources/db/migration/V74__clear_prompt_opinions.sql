-- V74: issue #575 — a decision-provider build stored the opinion generation
-- prompt (and its trailing section bullets) as the edition opinion. Clear the
-- opinion only when the stored opinion text itself carries the instruction;
-- other fields and already-null opinions stay untouched. CASE keeps the jsonb
-- cast away from malformed bodies so one bad row cannot block the deploy.
UPDATE editions
SET body = jsonb_set(body::jsonb, '{opinion}', 'null'::jsonb, false)
WHERE
    status = 'ready'
    AND body IS NOT NULL
    AND CASE
        WHEN pg_input_is_valid(body, 'jsonb') THEN body::jsonb #>> '{opinion,text}'
    END LIKE '%Write a brief editorial opinion%';
