# Times Up API: Kotlin -> Blood migration

Cutover landed: Kotlin `apps/times-up/api` deleted; `times-up-api` now runs
`apps/times-up/api-blood/build/times-up-api-blood` at `/times-up/api/`, with
`apps/times-up/jobs-blood` as the separate jobs runner and Valkey in compose.

## History

- 2026-12-28: Phase 2 scaffold `60432c08`, auth gate `19778404`, settings/view-settings/
  library/folder/feed/OPML/boards/board-entry/board-share/notes/highlights/article slices,
  shared request helpers, tx helper, Blood 0.0.26, opt-in WASI artifact, jobs runner.
- Cutover: Kotlin API deleted, `apiJars` now optional, migrations enabled by default
  (`TIMES_UP_MIGRATE_ENABLED=true`), Docker context updated.

## Remaining work

- Port remaining Kotlin slices (activities/search filters/full article query, interests,
  editions, AI, push, newsletters, MCP, connectors) from git history if needed.
- Implement real workers in `jobs-blood` and Valkey client wiring.
- Add BloodScript contract tests.
