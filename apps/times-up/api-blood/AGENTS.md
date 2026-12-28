# AGENTS.md

Times Up **Blood API microservice** (migration in progress). Runs side by side
with the Kotlin `apps/times-up/api` service until cutover. Own process, own image,
same `times_up` database.

- Keep the Kotlin `times-up-api` working until Phase 7 cutover.
- Never wipe `pgdata`. Migrations copy V1-V79 from the Kotlin service and are
  adopted via `flyway_schema_history` (`blood_api_lib.db.migrate`).
- Contract must match the Kotlin API: Bearer JWT (user-api JWKS), `401 {"error":"unauthorized"}`,
  `X-Api-Version: 1` on data routes, error envelope `{"error": string}`,
  exemptions for `/healthz`, `/readyz`, `/`, `GET /reading/{slug}`,
  `/websub/callback/{feedId}`, `POST /newsletter/inbound/{token}`.
- Poller/schedulers stay disabled by env flags while side-by-side with Kotlin.
- Run `blood check` and `blood test` after edits.

See `apps/times-up/BLOOD_MIGRATION.md` for phase status.
