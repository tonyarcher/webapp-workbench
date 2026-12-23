-- V6: enable statement statistics and tighten autovacuum on the two churning Silo tables.
-- Follows the guarded extension pattern from Times Up V79 so stock-Postgres
-- dev databases still migrate; once preloaded, the next API start creates the
-- extension in silo.

do $$
begin
    if current_setting('shared_preload_libraries') like '%pg_stat_statements%' then
        create extension if not exists pg_stat_statements;
    end if;
end $$;

-- articles and feeds churn from imports and pruning; the small interest tables
-- do not need per-table overrides.
alter table articles set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05);
alter table feeds set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05);
