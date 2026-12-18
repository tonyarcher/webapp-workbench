# D. Budgets, trust, and footprint

Part of the [Silo moonshot](../MOONSHOT.md). Container: #640.

Low storage is a goal, not a vibe. Real users now have hard per-user rows in
Silo, and a second writer will send feedback. This theme makes footprint
visible and bounded: measured budgets and stats, scoped rotatable writer tokens,
delete and export for per-user data, and query limits that keep serving cheap.

## D1. Storage budget and stats endpoint

Tracked as #659.

- **Why.** Without measured rows and bytes per table and per user, growth is
  invisible. Operators need to see the number go down after pruning and legacy
  cleanup.
- **What.** Extend the token-guarded read-only `GET /internal/stats` (which
  already reports prune counters and caps) with table row counts, approximate
  size or byte estimates, per-user max/avg context rows, and last
  prune/publish times. Emit a small JSON summary at startup and
  after prune. Define explicit budgets (max rows per user, global article
  window) and assert them in tests. Keep the query bounded; no new heavy table.
- **Half.** `api` and `deploy`.
- **Effort.** `S`.
- **First test.** MockMvc test guards stats with the admin token and shapes the
  response; service test computes counts from fakes and enforces the documented
  budget.

## D2. Scoped writer tokens and rotation

Tracked as #656.

- **Why.** One global `SILO_TOKEN` guards import and context writes. Once the
  Eightball companion also writes feedback, one leaked token could write any
  user's graph or library.
- **What.** Support named tokens with scopes (`import:write`,
  `context:write`, `feedback:write`, `admin`), constant-time comparison,
  and rotation. Accept the legacy `SILO_TOKEN` during migration and log token
  id (never secret). Update `deploy/.env.example` and compose docs; token
  values stay untracked.
- **Half.** `api` and `deploy`.
- **Effort.** `M`.
- **First test.** TokenGuard/service tests prove wrong-scope rejection, legacy
  token acceptance, and the `{error}` envelope on missing tokens.

## D3. Per-user delete and export

Tracked as #657.

- **Why.** Silo now stores hard per-user rows (nodes, mutes, source refs,
  context, aggregates), but nothing deletes or exports them when a reader asks
  or an account goes away. Rows outlive requests and silently inflate storage.
- **What.** Token-guarded `DELETE /internal/users/{userId}/interest-context`
  removes all per-user rows transactionally and idempotently. `GET` on the
  same internal path exports the stored snapshot and aggregates. Library rows
  are untouched. Document callers (Times Up and Eightball) and log without PII.
- **Half.** `api` and caller docs.
- **Effort.** `M`.
- **First test.** Service test deletes rows across all per-user tables while
  leaving feed/article rows; second delete is idempotent; MockMvc test rejects a
  missing token.

## D4. Query budgets, caching, and rate limits

Tracked as #658.

- **Why.** Wire load-more and Eightball polls can hit Silo continuously.
  Unbounded query windows and repeated reads waste database work even when
  storage stays small.
- **What.** Name and clamp candidate windows, batch sizes, and response bytes.
  Add `Cache-Control`/ETag where safe, a simple per-token rate limit
  returning 429 with Retry-After on the existing stack (no new library), and
  metrics. Eightball backs off quietly and keeps local cards on 429.
- **Half.** `api`, `eightball`, and `deploy`.
- **Effort.** `M`.
- **First test.** MockMvc test asserts clamped limits and the 429 envelope;
  Eightball smoke test handles 429 without dropping local cards.
