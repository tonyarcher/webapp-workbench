# AGENTS.md

Gateway umbrella UI: surfaces every app shares and no product owns.
Root AGENTS.md covers workflow, git, and monorepo rules.

- `src/apps-button.ts` — `wb-apps-button`, the upper-right apps launcher.
  Vanilla DOM with shadow DOM, no Lit: consumers include vanilla apps
  (eightball, clipstack) and Lit apps alike. It reads the catalog rendered
  from `apps.json` at `/apps.json` (buildSrc `GatewaySupport.kt`) and the
  signed-in user's launcher meta on user-api (filter text + pinned ids).
- `src/catalog.ts` and `src/meta.ts` are pure and smoke-tested; keep DOM
  out of them. `client/` next door stays headless — the DOM lives here.
- Attributes: `identity-base` (default origin-root `/user-api`) and
  `gateway-base` (default page origin). Apps with an injected absolute
  identity base (asset-origin deploys) pass it as `identity-base`.
- Signed-out or offline, the launcher still renders from the catalog; only
  saving is skipped. Never block a host app's header on it.

## Standalone contract

Every app must work outside the umbrella (own origin, dev server, no gateway)
and inside it. The launcher is optional chrome, never a hard dependency:

- Registration is a side-effect import; the bundle carries the code, so a
  standalone build works with no gateway present.
- Catalog, tile icons, and meta all degrade softly: a failed catalog fetch
  shows the empty state, a tile icon falls back from favicon.svg to icon.svg
  and then the neutral default image (never a letter), and a failed meta
  fetch disables saving. The button itself is a nine-dot dialpad in a
  rounded box (like Google's apps button) and needs no network assets.
  Cross-origin hosts set the element's accessTokenProvider to their OAuth
  token getter; the session cookie never rides cross-site.
- Hosts override origins with attributes, never code changes:
  `identity-base` (user-api), `gateway-base` (catalog + favicon origin),
  `catalog-url` (full catalog URL, for apps that host their own catalog).
- Do not make a host app's own assets, routes, or auth depend on umbrella
  presence. If the launcher is removed from a shell, the app must run
  unchanged.
