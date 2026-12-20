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
  migrations and connector dual-writes, never browsers.
- `PUT /internal/users/{userId}/interest-context` replaces one user's
  hard interest snapshot transactionally and is token-guarded.
- `GET /users/me/interest-context` derives the user from the validated JWT
  subject and returns only that user's context. Context is read-only to
  consumers; local mutes/hides stay on device. No feedback endpoint may
  rewrite interest nodes or mutes.
- `GET /internal/stats` is token-guarded and read-only. It reports table row
  counts, rough byte estimates, per-user max/avg context rows, and named
  budgets (500 interests, 500 mutes, 200 source refs, 500 signals per user;
  100000 articles, 10000 feeds; 512 KB snapshot).
- Interest context snapshots are bounded per user: 500 interests, 500 muted
  keys, 200 source refs, and a 512 KB serialized JSON ceiling
  (`MAX_SNAPSHOT_BYTES`). Over-cap writes are rejected with 400. A max-count
  snapshot with typical field sizes is ~90 KB; max-length fields can hit the
  byte ceiling before the row caps.
- Errors use the envelope `{error: string}`.

## Verification

- HTTP routes need MockMvc assertions with fake repos: feed list/one,
  articles by feed, import token rejection and apply.
