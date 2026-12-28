-- V79: Postgres tuning follow-up to docs/postgres-store-evaluation.md.
--
-- pg_stat_statements only loads when shared_preload_libraries includes it
-- (deploy compose sets that). Guard the extension so a dev database started
-- with stock settings still migrates; once preloaded, the next API start
-- creates the extension in times_up.
do $$
begin
    if current_setting('shared_preload_libraries') like '%pg_stat_statements%' then
        create extension if not exists pg_stat_statements;
    end if;
end $$;

-- Lower the autovacuum thresholds on the hot tables so dead tuples do not
-- wait for a 20% change to trigger a vacuum on million-row tables.
alter table articles set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05);
alter table article_topics set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05);
alter table article_state set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05);
alter table article_evidence set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05);
alter table article_bodies set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05);
alter table interest_action_log set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05);
