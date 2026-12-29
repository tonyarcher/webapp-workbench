# AGENTS.md

Times Up reader UI. Shared TypeScript / Lit / CSS / workflow: repo-root `AGENTS.md`.
The JSON API is `apps/times-up/api-blood` and the jobs runner is `apps/times-up/jobs-blood`.

## Auth

- Every reader signs in through `user-api` (OAuth2 Code + PKCE via
  `user-client`). API calls carry `Authorization: Bearer`.
- `app-shell` gates on a session. Each signed-in account keeps its own
  IndexedDB and account-scoped local state. Switching accounts swaps the active
  account and in-memory caches without leaking data across accounts. Removing an
  account or signing out the last account clears that account's local data.
  Ingest skips IndexedDB writes when the auth epoch changed mid-sync.
- Plain-HTTP LAN origins have no WebCrypto, so `user-client` falls back to its
  built-in SHA-256 for the S256 challenge. Same proof, no new dependency.
- The OAuth `redirect_uri` is the app root (`/times-up/` behind the gateway)
  and must match an `oauth_redirect_uris` row for client `times-up`. Every
  origin needs its own row, including a different `npm run dev` port. Production
  adds rows, not code.
- The API base resolves in `src/services/config.ts` `resolveApiBase()`: the
  `#app-config` block carried in `index.html`, then a build/dev `VITE_API_BASE`,
  then the relative `${BASE_URL}api`. The publish step renders the block with the
  app's API origin, so the same-origin gateway deploy ships the empty default
  (no substitution) while the asset-origin deploy injects the origin at runtime
  without rebuilding — the built `dist/` stays host-independent.

## Rules

- `src/services/` and `src/db/` are pure: no DOM, no component imports. All
  client reads and writes go through them, never raw IndexedDB in a component.
- A component must not hold shared data in its own fields. Keep it in a service,
  a store, or a cache the provider layer owns.
- Query and idb keys must include every parameter the query function closes
  over. A missing one pins an observer to stale data.
- Writes go to the database first, then the cache is updated or invalidated.
- Feed URLs are untrusted. Never pass one to `unsafeHTML`, `href`, or `img`
  without sanitising it.
- Never edit `dist/sw.js`. This app generates it with `write-sw.mjs` from
  `scripts/sw.template.js`, which embeds the hashed asset list.
- PWA paths are base-relative, or the app breaks under the `/times-up/` subpath.

## Verification

- API or schema changes need assertions in the `apps/times-up/api-blood` tests.
- Changes under `src/services/` or `src/db/` need assertions in the matching
  `scripts/smoke.ts` or `scripts/db/db-smoke.ts`.
