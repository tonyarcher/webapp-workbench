# AGENTS.md

Silo **API microservice** (source databroker). Own process, own image, own
database (`silo`). Identity is `user-api`, but Silo holds no user data:
reads require `X-Api-Version: 1` and writes require the `SILO_TOKEN`
header (`X-Silo-Token`, from the untracked `deploy/.env`).

## Rules

- `@Entity` plus `JpaRepository` for tables. Do not write JDBC DAOs.
- Vertical slices under `siloapi/`: `feeds`, `articles`, `imports`, plus
  `config/`, `db/`, `web/` infrastructure. One class per file.
- Library only: feeds pool + normalized articles. No subscriptions, read
  states, boards, highlights, or interest logic here — that is
  times-up-api product logic reading from Silo.
- `POST /internal/import` is the only write route. It upserts feed and
  article rows by id; callers are migrations and (later) connector
  dual-writes, never browsers.
- Errors use the envelope `{error: string}`.

## Verification

- HTTP routes need MockMvc assertions with fake repos: feed list/one,
  articles by feed, import token rejection and apply.
