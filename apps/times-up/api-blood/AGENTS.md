# AGENTS.md

Times Up **Blood API microservice**. Own process, own image, owns the `times_up` database.
The Kotlin API was deleted at cutover; `apps/times-up/jobs-blood` is the separate jobs runner.

- Never wipe `pgdata`. Migrations (V1-V79) are copied from the former Kotlin API and adopted via `flyway_schema_history` (`blood_api_lib.db.migrate`).
- Contract: Bearer JWT (user-api JWKS), `401 {"error":"unauthorized"}`, `X-Api-Version: 1` on data routes, error envelope `{"error": string}`, public exemptions for `/healthz`, `/readyz`, `/`, `GET /reading/{slug}`, `GET /boards/shared/{token}`, `/websub/callback/{feedId}`, `POST /newsletter/inbound/{token}`.
- Run `blood check` and `blood test` after edits.

See `apps/times-up/BLOOD_MIGRATION.md` for migration history.
