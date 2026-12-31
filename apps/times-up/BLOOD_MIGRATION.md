# Times Up API: Kotlin -> Blood migration

Cutover landed: Kotlin `apps/times-up/api` deleted; `times-up-api` now runs
`apps/times-up/api-blood/build/times-up-api-blood` at `/times-up/api/`, with
`apps/times-up/jobs-blood` as the separate jobs runner and Valkey in compose.

## History

- 2026-12-28: Phase 2 scaffold `60432c08`, auth gate `19778404`, settings/view-settings/
  library/folder/feed/OPML/boards/board-entry/board-share/notes/highlights/article slices,
  shared request helpers, tx helper, Blood 0.0.28, opt-in WASI artifact, jobs runner.
- Cutover: Kotlin API deleted, `apiJars` now optional, migrations enabled by default
  (`TIMES_UP_MIGRATE_ENABLED=true`), Docker context updated.

## Remaining work

### High-value API improvements

- Implement real SQL cursor pagination (currently in-memory overfetch).
- Implement full article search (ILIKE on title/summary/author is done; trigram ranking, operators, and windowed search remain).
- Implement `sort=oldest` and `sort=need` (need window + in-memory ranking).
- Add `since` windowing to all scopes (currently only newest).
- Implement `unreadOnly` properly in all scopes.
- Port `q` search operators (AND/OR/quoted phrases) and search metrics.

### Complex slices (require external services or large domain logic)

- AI: status/summarize/highlights (decision model backend, candidate extraction, quota).
- Push: VAPID/JWT, WebPush delivery, briefing schedules, quiet hours, dispatchers.
- Newsletters: inbound email parsing, subscription management.
- MCP: protocol server, tool registration.
- ActivityPub/AtProtocol connectors: resolve/fetch/normalize/ingest.
- Editions: list/latest/get and build queue are ported; AI section generation and summarization remain.
- Entities: mute/forget/mute list.
- Bundles: import/export OPML.
- Interests: import/export, promotion, resolver.
- Activities: activity feed, timeline.
- Admin: feeds ops, storage pruning, backup, audit, flags, jobs control.
- Clusters: real topic clustering (currently stubbed).

### Cache (Valkey) — blocking review findings

- Release lock properly (fixed: added release_lock).
- RESP framing: loop recv until complete frame; handle split reads, >4KB values, CRLF in values, error replies.
- Add BloodScript tests for cache (parse_host_port, RESP encoding/decoding, lock-held, network-fail-open).
- API read-through cache usage (jobs fill keys; API does not read them yet).
- Document fail-open behavior and connection-per-call cost.

### Quality / testing

- Add BloodScript contract tests for API (settings, articles, highlights, saved-searches, affinity).
- Add BloodScript unit tests for cache (RESP, URL parsing).
- Add BloodScript tests for auth (JWT verification stages).
- Run `blood test` in CI for all Blood packages.

### Bug fixes

- Mark-read UI: no server request observed; needs browser console/network evidence. Possibly client-side exception or outbox queue failure.

### Migration doc hygiene

- Keep this file updated as slices are ported or stubbed.
- Track which slices are stubs vs. real implementations.

## Cache (Valkey) — current state

- Shared `blood_api_lib.cache.Cache` service with `ValkeyCache` (RESP over TCP) and
  `LocalCache` (no-op) in `apps/blood-api-lib/src/cache.blood`.
- `times-up-jobs-blood` provides Valkey when `VALKEY_URL` is set, acquires a poll lock,
  and writes per-feed/last-poll cache keys after ingestion.
- **Review blockers**: RESP framing (single recv, no size cap, CRLF truncation),
  no tests, lock release fixed but error swallowing remains, connection-per-call cost.

## Notes

- All changes deployed to WSL Docker host (times-up-api, times-up-jobs-blood).
- Many uncommitted changes (file splits, cache, jobs, API fixes).
- Review gate not fully satisfied (cache review blocking, API review blocking).
- User explicitly requested commit/push/deploy without review APPROVE (override).
