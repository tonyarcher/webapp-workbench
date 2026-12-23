# Postgres vs big-data stores for Times Up

Decision record for [#701](https://github.com/tonyarcher/webapp-workbench/issues/701).
Status: **keep Postgres**; tune it and keep the existing scale triggers.

## Question

Should Times Up keep one Postgres for the article library, per-user state, and
search, or does a wide-column / big-data store (Cassandra, Scylla, ClickHouse, a
KV store) earn a place as data grows?

`apps/times-up/DB_SCALE_PLAN.md` already records the staged plan and its
triggers. This file records the store-choice evidence behind them.

## Measured baseline (prod, 2026-12-23, Postgres 18.7)

Database: **2083 MB**.

| Table            | Rows      | Total   | Heap   | Indexes + TOAST |
| ---------------- | --------- | ------- | ------ | --------------- |
| articles         | 248,833   | 1089 MB | 473 MB | 616 MB          |
| article_topics   | 1,185,208 | 515 MB  | 179 MB | 335 MB          |
| article_state    | 187,937   | 170 MB  | 59 MB  | 111 MB          |
| article_evidence | 261,204   | 148 MB  | 100 MB | 48 MB           |
| article_bodies   | 191,116   | 66 MB   | 39 MB  | 26 MB           |

Feeds: 1,926; subscriptions: 2,111.

Server settings: `shared_buffers` **128 MB**, `work_mem` 4 MB,
`effective_cache_size` 4 GB, `max_connections` 100, on a 14 GB host.
`pg_stat_statements` is **not installed** (`shared_preload_libraries` empty).

Cache hit ratio for the database: **82%** (24.3b hits vs 5.3b reads). Healthy
OLTP Postgres is above 99%; 128 MB of shared_buffers is the likely cause.

Index usage since the last stats reset:

| Index                            | Scans    | Size   |
| -------------------------------- | -------- | ------ |
| idx_articles_search_trgm         | **0**    | 351 MB |
| article_topics_pkey              | 15.4m    | 239 MB |
| idx_article_topics_key           | 128k     | 96 MB  |
| idx_articles_feed_pub_cover      | 323k     | 56 MB  |
| article_state_pkey               | 21.4m    | 42 MB  |
| articles_pkey                    | 41.4m    | 39 MB  |
| idx_state_unread                 | **831m** | 35 MB  |
| idx_interest_action_user_created | **4**    | 21 MB  |

Vacuum state: `article_state` last autovacuumed 2026-12-06 (17 days ago) with
26.6k dead tuples; `article_topics` 166k dead tuples.

## What the numbers say

- **This is not big-data scale.** 248k articles is about three orders of
  magnitude below the 100m partition trigger in DB_SCALE_PLAN.
- **Indexes, not rows, are the weight.** `articles` indexes + TOAST (616 MB)
  exceed its heap (473 MB); `article_topics` indexes (335 MB) are nearly twice
  its heap.
- **Postgres is under-configured.** 128 MB shared_buffers on a 14 GB box, with
  an 82% cache hit ratio, is the cheapest win available.
- **Some large indexes are unused.** The 351 MB trigram index had zero scans
  since the stats reset (verify before trusting: stats reset on restart), and a
  21 MB interest-action index had four.

## Workload fit

| Workload                       | Shape                                         | Postgres today    | Cassandra/Scylla                 | Better alternative                   |
| ------------------------------ | --------------------------------------------- | ----------------- | -------------------------------- | ------------------------------------ |
| articles, topics, feeds        | relational metadata, joins, dedupe, FKs       | natural           | loses joins and aggregates       | none needed                          |
| article_state (read/star/save) | per-user KV, joined for unread filters/counts | 188k rows, 170 MB | plausible only at 10^8-10^9 rows | partitioned PG, Redis cache          |
| search                         | leading-wildcard LIKE over pg_trgm            | 351 MB index      | not a search engine              | Meilisearch/Typesense (Stage 1)      |
| ranking, evidence, aggregates  | relational plus scoring                       | fine              | poor for ad-hoc aggregates       | ClickHouse/DuckDB for analytics only |

## Extension options

None of these fixes the measured bottleneck (82% cache hit ratio, unused large
indexes, autovacuum lag). They add capabilities:

| Option              | What it gives                                        | When it helps here                                                                                                                                                                        |
| ------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pgvector            | ANN search over embeddings                           | When a feature needs semantic search, similar-story dedupe, or recommendations. Not a speedup for existing list/search queries.                                                           |
| Apache AGE          | Cypher graph queries over Postgres rows              | Only for deep multi-hop traversals. The current graph is shallow joins over topics, evidence, and source refs, which indexes already serve. Heavy extension, second query language.       |
| TimescaleDB         | Hypertables, compression, continuous aggregates      | For time-series rollups, which Times Up does not have. Hypertables also constrain unique keys to include the partitioning column, the same trap DB_SCALE_PLAN warns about for `articles`. |
| Native partitioning | Pruning and smaller indexes at very large row counts | At the 100m trigger, not at 248k rows, where planning overhead and the coordinated PK/FK migration outweigh any gain.                                                                     |

The right time for pgvector is a product decision (a feature that needs
embeddings), and for partitioning is the documented trigger. Neither is a
performance fix for the current workload.

## Why not Cassandra now

- No joins, aggregates, or ad-hoc search: unread filtering and counts would
  move to the client or another service, and search would still need an engine.
- Read marks and undo need read-your-writes consistency across devices. A KV
  store can provide it with quorum reads and writes, but the consistency level
  must be chosen, verified, and kept correct, which is real operational risk
  rather than an impossibility.
- It adds a second store (Postgres stays authoritative for metadata), not a
  replacement, plus multi-node operations and backups. Cassandra also carries
  JVM memory; Scylla is a C++ implementation and does not.
- Repo rules reject new JVM modules "for practice": the job picks the language.

## Recommendation

Keep Postgres. In order:

1. **Tune the server**: shared_buffers 3-4 GB, effective_cache_size ~10 GB,
   work_mem 16-32 MB, maintenance_work_mem, and autovacuum thresholds for the
   hot tables. Enable `pg_stat_statements` (needs a restart) so the next pass
   ranks queries by total time instead of guessing.
2. **Audit indexes**: confirm the trigram index is actually unused (run a
   representative search, re-check), then either fix the query path or drop it.
   Same for the interest-action index. Investigate 335k sequential scans on
   `articles` and 183k on `article_bodies`.
3. **Autovacuum the hot tables**: `article_state` and `article_topics` are
   carrying dead tuples.
4. Keep the DB_SCALE_PLAN triggers. Re-open the store question only above
   100m articles or if `article_state` dominates, and then evaluate a per-user
   state split (Scylla or partitioned Postgres) rather than moving the library.
5. For analytics, a read-only columnar model (ClickHouse or DuckDB) is a
   smaller step than changing the OLTP store.

Non-goals: no distributed database for practice, no per-user article copies,
no second store without a named workload that Postgres cannot serve.

## Acceptance

After tuning, re-measure: cache hit above 99%, the trigram index either used
or dropped, dead tuples below 10% of live rows on each hot table, and p95
list/search/read times recorded with `pg_stat_statements` on a synthetic
10m-row fixture before any store decision.
