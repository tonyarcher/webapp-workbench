CREATE TABLE briefing_deliveries (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    slot_date DATE NOT NULL,
    slot_kind VARCHAR(16) NOT NULL,
    edition_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, slot_date, slot_kind)
);
