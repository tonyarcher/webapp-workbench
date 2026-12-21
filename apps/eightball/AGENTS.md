# AGENTS.md

Eightball (fediverse vertical scroll). Shared TypeScript / CSS / workflow: repo-root
`AGENTS.md`.

## Rules

- **Lit is banned here.** The `eb-*` elements are vanilla DOM on top of
  `VanillaElement` in `src/web-components/vanilla-element.ts`; controller types
  are local to `controller-types.ts`. Do not import `lit` or add it back.
- A component must not hold shared state in its own fields. Keep it in a
  service, a store, or a cache the provider layer owns.
- Wherever state is cached, the cache key must include every closed-over
  parameter — instance, feed type, sort, nsfw filter, and software version.
  Omitting one pins an observer to a stale provider or filter, which reads as
  wrong data rather than as a bug.
- Writes go to the database first, then the cache is updated or invalidated.
  Reversing that order shows stale data on failure.
- Settings read-modify-write happens inside a single readwrite transaction.
  Splitting it loses a concurrent change.
- No raw IndexedDB in components. Go through `src/db/`.
- Every `href` and `src` derived from instance, post, or community data goes
  through `safeUrl()` in `src/services/url.ts`.
- Wire reads Silo slim picks/reasons and bounded interest context only; local mutes, chain, mix, salt, brake, and fallback stay local. No new Silo endpoints for hands/clusters/search.
- The `eb-*` elements in `src/web-components/` are local UI. The shared piece is
  `vertical-scroll-component`, not these screens; other apps must not import them.
- After editing `apps/vertical-scroll-component`, rebuild it before this app
  picks the change up.
- The product moonshot lives in `MOONSHOT.md` and the `moonshot/` theme
  files beside it. Open slices are GitHub issues labeled
  `eightball` and `moonshot`; mark an item shipped in its theme
  file when its issue closes.

## Verification

- Service, database, and query changes need assertions in the matching
  `scripts/*-smoke.ts`.
