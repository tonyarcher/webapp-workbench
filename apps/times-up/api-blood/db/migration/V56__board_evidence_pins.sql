-- V56: evidence pins on boards (L2 evidence tray). A pin snapshots one
-- verbatim provenance slice (quote/figure) onto a board so the tray keeps
-- it even if the article later changes or disappears.
create table if not exists board_evidence_pins (
    id uuid primary key,
    board_id uuid not null references boards (id) on delete cascade,
    article_id text not null,
    article_title text not null default '',
    feed_title text,
    link text,
    evidence_id text not null,
    kind text not null,
    evidence_text text not null,
    note text not null default '',
    sort_order integer not null default 0,
    added_at timestamptz not null default now(),
    unique (board_id, evidence_id)
);

create index if not exists board_evidence_pins_board_order_idx
on board_evidence_pins (board_id, sort_order, added_at);
