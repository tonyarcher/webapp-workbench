# Times Up API: Kotlin -> Blood migration

Status doc for the incremental migration of `times-up-api` from Kotlin/Spring to Blood.
Keep this file updated on every phase commit.

## Goal

- Port `apps/times-up/api` (Kotlin/Spring, 910 .kt files, 45 slices, 85 controllers, 79 Flyway migrations, 367 test files) to a Blood native service.
- Build shared Blood libraries as needed (HTTP/feed/HTML/S3/WebPush/ActivityPub/MCP/crypto extensions).
- Keep `/times-up/api/`, service name `times-up-api`, database `times_up`, port `3000`, and the `apps/times-up/app` client contract unchanged.
- Delete Kotlin only after parity is verified.

## Rules

- Work on `develop` in the main checkout (no worktrees/feature branches).
- Each phase is a reviewable unit: scoped verification -> `review` APPROVE -> conventional commit -> push -> deploy.
- Kotlin and Blood run side by side until cutover. Do not break the existing Kotlin `times-up-api`.
- Never wipe `pgdata`. Never commit `.env` / secrets.
- Keep V1__V79 Flyway SQL migrations verbatim; Blood `migrate` adopts `flyway_schema_history`.

## Side-by-side strategy

- Target shape: split into 2 binaries later (**API** and **jobs runner**) when poller/ingest/jobs are ported; cache will be **Valkey** in a new Docker service.

- Phases 2-6 add `times-up-api-blood` (Blood) at route `/times-up/api-blood/` while Kotlin keeps `/times-up/api/`.
- Both services use the same `times_up` database and the same V1-V79 migrations.
- Poller/scheduler jobs are gated by env flags during side-by-side operation to avoid duplicate writers.
- Phase 7 cutover: rename/swap Blood into `times-up-api` + `/times-up/api/`, then delete Kotlin.

## Execution plan (finish)

1. **Contract harness**: diff Kotlin vs Blood responses against the same seeded `times_up` DB for every ported endpoint.
2. **Platform**: JWKS cache, identity provisioning, request-id/trace propagation, error mapping, version/auth gates, CORS, rate limits, pagination/cursor helpers.
3. **Tx library**: upgrade `blood_api_lib.tx` to a safe lifecycle API (Tx handle / run-with-rollback; no caller-forgot-rollback). Add rollback/error-masking tests.
4. **Core reads**: library/folders/feeds/articles/home/search/settings/view-settings/highlights/boards/notes/saved searches.
5. **Core writes**: folder/feed mutations, states, save/unsave, board mutations, settings writes.
6. **Jobs runner binary**: poller/ingest/offload/websub/newsletter/push/digest/cleanup as separate binary + compose service.
7. **Integrations**: activitypub/atprotocol/reddit/youtube/mcp/webhooks/silo/connectors.
8. **Valkey cache**: new compose service + Blood client wrapper; use for JWKS and hot read caches.
9. **Cutover**: route swap, delete Kotlin, remove JVM build/deploy path for times-up.

## Phases

| Phase | Scope                                     | Status      | Commit | Notes                                                                                             |
| ----- | ----------------------------------------- | ----------- | ------ | ------------------------------------------------------------------------------------------------- |
| 0     | Inventory + contract baseline + this plan | in progress | -      | Contract inventory still to capture in detail.                                                    |
| 1     | Shared Blood libraries (build as needed)  | not started | -      | Extend `blood-api-lib`/`blood-crypto`; add new libs only when required.                           |
| 2     | Bootstrap Blood service alongside Kotlin  | in progress | -      | Scaffold `apps/times-up/api-blood`, compose+gateway+catalog wiring, healthz/readyz.               |
| 3     | Platform + auth contract                  | not started | -      | JWKS auth, X-Api-Version, request IDs/logging, error envelope, CORS.                              |
| 4     | Core reader slices                        | not started | -      | feeds/articles/fetch/ingest/poller/storage/searchops/settings/highlights/boards/alerts/notes.     |
| 5     | Discovery/interests/features              | not started | -      | interests/discover/clusters/entities/facets/frontpage/ask/bundles/editions/jobs etc.              |
| 6     | Integrations                              | not started | -      | activitypub/atprotocol/reddit/youtube/websub/newsletter/push/mcp/silo/connectors/scrape/webhooks. |
| 7     | Cutover + delete Kotlin                   | not started | -      | Swap route/service name, remove Kotlin API, update docs/build wiring.                             |

## Current inventory (baseline)

- Kotlin source: `apps/times-up/api/src/main/kotlin/timesupapi` (910 .kt files, 45 slices, 85 controllers).
- Kotlin tests: `apps/times-up/api/src/test` (367 .kt files).
- Flyway migrations: 79 SQL files (`V1__schema.sql` ... `V79__postgres_tuning.sql`).
- Current deploy: JVM jar (`apps.json.apiJars.times-up-api`) + `deploy/times-up-api/Dockerfile`.

## Verification log

- 2026-12-28: Phase 3 auth gate: `19778404` enforces bearer auth before version/unmatched checks, matches Kotlin public exemptions (healthz/readyz/root/oauth unversioned rules, reading/websub/newsletter/boards shared public), offline mode validates bearer before 503. blood check/lint/test pass.

- 2026-12-28: Plan created. No code changes deployed yet.

## Open decisions / risks

- Blood stdlib gaps for HTTP/TLS/XML/RSS/Atom/HTML/S3/scheduling/MCP/WebPush must be proven per library.
- P-256 JWS implementation in `apps/blood-crypto` is security-sensitive; review before JWT trust.
- Avoid duplicate pollers/schedulers while both services share `times_up`.
- `review` subagent has small step budget; split large diffs by area.
