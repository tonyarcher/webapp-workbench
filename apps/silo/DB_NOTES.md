# Silo database notes

Decision record for what Silo reuses from the recent Times Up Postgres
changes ([#700](https://github.com/tonyarcher/webapp-workbench/issues/700),
[#701](https://github.com/tonyarcher/webapp-workbench/issues/701),
[#702](https://github.com/tonyarcher/webapp-workbench/issues/702)) and what
stays Times Up-only.

## Measured prod baseline (2026-12-23, Postgres 18.7)

Silo owns the `silo` database in the same Postgres container as `times_up`.

| Table                | Live rows | Dead % | Total size |
| -------------------- | --------- | ------ | ---------- |
| `articles`           | 34,530    | 10.41% | 39 MB      |
| `feeds`              | 1,919     | 3.80%  | 528 kB     |
| `interest_nodes`     | 501       | 0%     | 240 kB     |
| `interest_signals`   | 501       | 0%     | 192 kB     |
| `interest_contexts`  | 2         | 0%     | 24 kB      |
| `interest_mutes`     | 2         | 0%     | 24 kB      |
| `source_refs`        | 0         | -      | 64 kB      |
| `user_topic_signals` | 0         | -      | 24 kB      |

Measured before the #703 deploy applied V5; that deploy dropped
`interest_signals`. Database size: **48 MB**; 2 users with interest rows. This
is well below the Times Up scale triggers in
[`apps/times-up/DB_SCALE_PLAN.md`](../times-up/DB_SCALE_PLAN.md)
and the store decision in [`docs/postgres-store-evaluation.md`](../../docs/postgres-store-evaluation.md).

## Reused from the Times Up work

- **Cluster tuning already applies.** Silo shares the Postgres container, so
  `shared_buffers=3GB`, `effective_cache_size=10GB`, `work_mem=16MB`,
  `maintenance_work_mem=512MB`, `autovacuum_naptime=15s`,
  `autovacuum_vacuum_cost_limit=1000`, and the preloaded
  `pg_stat_statements` library apply to `silo` too. Do not split Silo into
  its own tuning profile until it has a measured workload that differs.
- **Optional rows.** `interest_contexts` is already an optional metadata row,
  not a required companion to the interest graph, which is the same shape as
  Times Up's `view_settings` profile table (#700).

## Already implemented in Silo

These were Silo decisions, not blindly copied from Times Up, but they follow the
same ideas:

- **Feed identity (V4).** Canonical URL merge and `feeds_xml_url_uidx` are
  Silo's implementation for #648, modeled on Times Up's feed-pool dedupe and
  `uq_feeds_xml_url` in
  [`V3__identity_and_pool.sql`](../times-up/api/src/main/resources/db/migration/V3__identity_and_pool.sql).
- **Compact aggregates (V5).** `interest_signal_aggregates` replaces the old
  append-only `interest_signals` log per Silo #652. Times Up still keeps its
  own append-only `interest_action_log`, which V79 tunes instead of replacing,
  so do not treat the two shapes as interchangeable across services.

## Concrete follow-ups worth doing in Silo

1. **Create the `pg_stat_statements` extension in `silo`.** The library is
   preloaded cluster-wide, but each database needs its own
   `CREATE EXTENSION`. Add the guarded pattern from
   [`V79__postgres_tuning.sql`](../times-up/api/src/main/resources/db/migration/V79__postgres_tuning.sql)
   (only when preloaded) so stock-Postgres dev databases still migrate. Without
   it, Silo queries cannot be ranked by total time.
2. **Lower autovacuum thresholds on `articles` and `feeds`.** `articles` is at
   10.4% dead tuples; the other tables have no meaningful churn. Set
   `autovacuum_vacuum_scale_factor=0.05` and
   `autovacuum_analyze_scale_factor=0.05` on those two tables only. This is
   cheap insurance as the library grows toward the 100,000-article cap.
3. **Re-measure after [`#703`](https://github.com/tonyarcher/webapp-workbench/issues/703) settles.**
   The prod crash loop inflated `flyway_schema_history` scans and host CPU.
   Once Silo stays up, capture `pg_stat_statements` and `pg_stat_user_indexes`
   over normal traffic before changing indexes.

## Deliberately not ported now

- **JSONB for the interest graph.** `interest_nodes` and `source_refs`
  are aggregated with `GROUP BY` in `AggregatedInterestsService`;
  `interest_mutes` and `interest_signal_aggregates` are read and upserted per
  user in `InterestContextService`. A JSONB document would lose the
  uniqueness constraints and make the aggregate and budget queries harder. Keep JSONB for open-ended profile/settings documents
  if a real consumer appears; then copy the V78 rules: API validation, a
  Postgres size `CHECK`, and no GIN index until a query searches inside the
  document. The same applies to storing keyword/topic lists as JSONB arrays:
  per-key weights, uniqueness, and aggregation want rows, not documents.
- **Covering indexes (V76/V77).** Silo's article picks load whole article rows
  for scoring and the table is 32 MB of heap. A covering index would add write
  cost without making the query index-only. Revisit if `articles` approaches
  the 100,000-row cap or pick p95 becomes measurable.
- **Body offload and storage pressure (Q1).** Silo is a metadata mirror; it
  never stores article bodies. `LibraryPolicy` already caps the library at
  100,000 articles and 5,000 feeds with a default 30-day retention window and
  a pruner.
- **Big-data stores, pgvector, AGE, TimescaleDB, and partitioning.** The
  48 MB database is far below the Times Up triggers. Re-open the store question
  only if the article library exceeds its cap or the interest graph dominates
  query time; a product need for semantic search is the separate trigger for
  `pgvector`.

## Index audit

All Silo indexes are small (largest: `articles_pkey` at 4.4 MB,
`articles_feed_published_idx` at 1.9 MB). There is no unused large index to
drop.

| Index                             | Scans  | Size   | Decision                                          |
| --------------------------------- | ------ | ------ | ------------------------------------------------- |
| `articles_pkey`                   | 61,876 | 4.4 MB | Keep; primary key and article lookups.            |
| `articles_feed_published_idx`     | 64     | 1.9 MB | Keep; feed article pages order by published time. |
| `feeds_pkey`                      | 54,249 | 88 kB  | Keep; import upserts.                             |
| `interest_nodes_user_enabled_idx` | 38     | 40 kB  | Keep; aggregated interests and per-user listing.  |
| `feeds_xml_url_uidx`              | -      | -      | Keep; identity uniqueness from V4.                |
| `interest_signals*`               | 2      | 64 kB  | Dropped by V5.                                    |

Unique and primary-key indexes are required even at zero scans; do not drop
them based on counters alone. The high sequential-scan count on
`flyway_schema_history` came from the #703 restart loop.

`ArticlePicksService` also queries recent articles across feeds by
`published_at` without a dedicated `published_at` index. At 34,530 rows the
58 sequential scans read about 886k tuples and are cheap. If rows approach the
100,000 cap or pick latency regresses, measure first and then consider
`(published_at DESC, id)` or a covering variant.

## Foreign keys and soft pointers

- `articles.feed_id` is a real foreign key to `feeds.id`.
- Per-user tables (`interest_nodes`, `interest_mutes`, `interest_contexts`,
  `source_refs`) do not reference a local users table: identity is owned by
  `user-api`, and Silo does not have that table. This is intentional.
- `source_refs.source_id` is a deliberate soft pointer across services and
  source kinds. Never make it a foreign key.
- Any new intra-Silo `*_id` reference should be a real foreign key in the same
  migration, following the Times Up V71 rule.
