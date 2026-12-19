-- Compact per-user topic signals from the starter page. One upsert row per
-- user/topic; no event history or per-article fan-out.
CREATE TABLE IF NOT EXISTS user_topic_signals (
    user_id uuid NOT NULL,
    topic_key varchar(255) NOT NULL,
    label varchar(255) NOT NULL DEFAULT '',
    volume varchar(16) NOT NULL,
    framing varchar(16) NOT NULL DEFAULT 'any',
    handled_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, topic_key),
    CONSTRAINT user_topic_signals_volume_check CHECK (volume IN ('less', 'neutral', 'more', 'mute')),
    CONSTRAINT user_topic_signals_framing_check CHECK (framing IN ('supportive', 'balanced', 'opposing', 'any'))
);
CREATE INDEX IF NOT EXISTS user_topic_signals_user_handled_idx
ON user_topic_signals (user_id, handled_at DESC);
