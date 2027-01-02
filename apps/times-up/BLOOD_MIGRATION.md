# Times Up API: Kotlin -> Blood migration

Cutover landed: Kotlin `apps/times-up/api` deleted; `times-up-api` runs
`apps/times-up/api-blood/build/times-up-api-blood` at `/times-up/api/`, with
`apps/times-up/jobs-blood` as the separate jobs runner. Blood toolchain is 0.0.30.

## History

- 2026-12-28: Phase 2 scaffold `60432c08`, auth gate `19778404`, settings/view-settings/
  library/folder/feed/OPML/boards/board-entry/board-share/notes/highlights/article slices,
  shared request helpers, tx helper, opt-in WASI artifact, jobs runner.
- Cutover: Kotlin API deleted, `apiJars` now optional, migrations enabled by default
  (`TIMES_UP_MIGRATE_ENABLED=true`), Docker context updated.
- 2027-01-01: Blood 0.0.30 upgrade (`2480ddf6`), service worker removal, article LIMIT fix,
  user-api Bearer `/me` + `/me/meta`, and #737 slice ports: admin feed ops + similar feeds
  (`603bf3e0`), `/numbers` + disagreements (`ce1a5da2`, `60156b91`), `/feeds/{id}/source`
  (`f64d8441`), article provenance (`03ad0617`), config-driven `/ai/status`.

## Remaining work

### Ported (close out the old backlog)

- Bound SQL cursor pagination, all four sort modes (`hot`, `newest`, `oldest`, `need`),
  `since` windowing, and `unreadOnly` across scopes are implemented in `db/articles.blood`.
- Bundles list/get/import/OPML, editions list/latest/get/build, article cluster,
  image/body/excerpt/provenance, admin feed ops, similar feeds, source info, and numbers
  are implemented in Blood.
- Server AI is a documented product decision: `/ai/status` reports `available:false` by
  default; `/ai/summarize` and `/ai/highlights` stay unported while the reader uses the
  on-device model. `TIMES_UP_AI_ENABLED=true` is default-deny without those routes.

### Complex slices (require external services or large domain logic)

- AI: `/ai/summarize`, `/ai/highlights`, decision-model backend, candidate extraction, quota.
- Push: VAPID/JWT, WebPush delivery, briefing schedules, quiet hours, dispatchers.
- Newsletters: inbound email parsing, subscription management.
- MCP: protocol server, tool registration.
- ActivityPub/AtProtocol connectors: resolve/fetch/normalize/ingest.
- Editions: AI section generation and summarization.
- Entities: mute/forget/mute list.
- Interests: import/export, promotion, resolver.
- Activities: activity feed, timeline.
- Admin: storage pruning, backup, audit, flags, jobs control.
- Clusters: real topic clustering (stored clusters are read; generation remains).

### Cache (Valkey) — review findings still open

- RESP framing: loop recv until complete frame; handle split reads, >4KB values, CRLF in values, error replies.
- Add BloodScript tests for cache (parse_host_port, RESP encoding/decoding, lock-held, network-fail-open).
- API read-through cache usage (jobs fill keys; API does not read them yet).
- Document fail-open behavior and connection-per-call cost.

### Quality / testing

- Add BloodScript contract tests for API (settings, articles, highlights, saved-searches, affinity).
- Add BloodScript unit tests for cache (RESP, URL parsing).
- Add BloodScript tests for auth (JWT verification stages).
- Keep `blood test` running in CI for all Blood packages.

## Notes

- Run `blood check && blood test && blood lint && blood build` per package plus
  `tools/blood-policy/build/blood-policy-check apps blood-policy.json`.
- Deploy Linux ELF binaries built on WSL 0.0.30 with `npm run deploy`.
