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
  subject and returns only that user's context.
- Errors use the envelope `{error: string}`.

## Verification

- HTTP routes need MockMvc assertions with fake repos: feed list/one,
  articles by feed, import token rejection and apply.
