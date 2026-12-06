-- V59: stored body word count so list rows can show real reading time and
-- gate long-piece affordances without carrying body text in list payloads.
-- Backfill is approximate (chars/6 inline, compressed bytes/2 offloaded);
-- DbBodyStore.put writes the exact count on every body write.
alter table articles add column if not exists body_words integer;
update articles a set body_words = sub.words from (
    select
        b.article_id as id,
        case
            when b.content_html is not null then (length(b.content_html) / 6)::int
            when b.byte_size is not null then (b.byte_size / 2)::int
            else 0
        end as words
    from article_bodies b
) sub where a.id = sub.id;
