# AGENTS.md

Silo **API microservice** (source databroker). Own process, own image, own
database (`silo`). Identity is `user-api`. Silo holds hard per-user
interest rows and derived context; source references are soft logical
pointers and never require article rows. User context reads require a
validated Bearer JWT plus `X-Api-Version: 1`; service writes require the
`SILO_TOKEN` header (`X-Silo-Token`, from the untracked `deploy/.env`).

## Rules

- `@Entity` plus `JpaRepository` for tables. Do not write JDBC DAOs.
- Vertical slices under `siloapi/`: `feeds`, `articles`, `imports`, plus
  `config/`, `db/`, `web/` infrastructure. One class per file.
- Global library plus derived user graph: feeds/articles remain shared
  metadata, while interest nodes/signals/mutes/contexts are per-user rows.
  No subscriptions, read states, boards, or highlights here. Times Up
  remains the initial interest editor and lane scorer; Silo is the broker
  store Eightball reads.
- Source references are soft pointers (`source_kind` + `source_id` text).
  They must never require a matching article/feed row.
- `POST /internal/import` upserts feed and article rows by id for
  migrations and connector dual-writes, never browsers. Imports reject when
  new rows would exceed `LibraryPolicy.MAX_FEEDS` (5,000) or
  `LibraryPolicy.MAX_ARTICLES` (100,000) with HTTP 413 `{error}`; updating
  existing rows is allowed at the cap.
- The global library is bounded: `LibraryPruner` runs weekly by default
  (`SILO_PRUNE_MS`, default `604800000` ms). It deletes articles published
  before `SILO_ARTICLE_RETENTION_DAYS` (default 30 days, matching the 720-hour
  max picks window) and old feeds with no remaining articles when
  `SILO_PRUNE_EMPTY_FEEDS` is true (default). When the library is over
  `LibraryPolicy.MAX_ARTICLES`, the same run evicts the oldest unreferenced
  articles until it is back under the cap (protected rows and their feeds
  stay). A row named by a context `source_refs` entry is never deleted; the
  soft ref stays readable. Pruning never modifies source refs, interest rows,
  or contexts. Feed candidates are locked before delete so a concurrent import
  cannot break the feed delete with a new child article.
- `GET /internal/stats` is token-guarded and read-only; it reports prune
  counters and the active retention caps. No table stores prune history.
- `PUT /internal/users/{userId}/interest-context` replaces one user's
  hard interest snapshot transactionally and is token-guarded.
- `GET /users/me/interest-context` derives the user from the validated JWT
  subject and returns only that user's context.
- Errors use the envelope `{error: string}`.

## Verification

- HTTP routes need MockMvc assertions with fake repos: feed list/one,
  articles by feed, import token rejection and apply.
