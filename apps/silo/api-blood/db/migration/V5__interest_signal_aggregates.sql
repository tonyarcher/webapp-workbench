-- Replace append-only interest_signals history with compact per-user aggregates (Silo #652).

DROP TABLE IF EXISTS interest_signals;

CREATE TABLE interest_signal_aggregates (
    user_id uuid NOT NULL,
    kind text NOT NULL,
    key text NOT NULL,
    action_count integer NOT NULL DEFAULT 0,
    last_action text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, kind, key)
);

CREATE INDEX interest_signal_aggregates_user_updated_idx
ON interest_signal_aggregates (user_id, updated_at DESC);
