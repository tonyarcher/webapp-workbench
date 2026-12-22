# AGENTS.md

Instructions for AI agents working in this monorepo.
Read the workspace `AGENTS.md` before touching that app or package.

## How to maintain this file

This file holds **rules, not inventories**. Apply one test to every sentence: if it
became false, would a build, test, typecheck, or lint fail? If yes, it is a rule and the
repo polices it. If no, it is a copy of something the code already records, and it will
rot silently.

So do not add lists of apps, packages, files, scripts, endpoints, exports, or services
here, and do not restate a count. Put those where they are derived — `apps.json`,
`package.json`, a Gradle or Vite config, or the filesystem — and point at it. When a fact
is only knowable by reading the code, say where to read it instead of copying it.

Two things are exempt, because they are decisions rather than listings: naming a
convention that differs from the norm (sloan's decorator-free Lit), and stating a
prohibition with its reason. Named gotchas and "do not do X because Y" warnings are the
reason this file exists. Keep them.

Prefer a rule that generalizes over an example that needs updating.

## Project

npm-workspaces monorepo of small TypeScript web apps plus Kotlin APIs.
Most apps are Vite + Lit custom elements (no UI framework). Sloan is the
exception: plain Vite static SPA with decorator-free Lit.
Shared code lives under `apps/` too, beside whatever serves it. JVM APIs are
Gradle / Kotlin, not Node.

**Services:** `user-api` is a standalone identity provider (OAuth/OIDC, JWKS).
Other apps are clients. Each webapp that needs Postgres has **its own API**
and **its own database** so that API can be cloned into another repo later.
Do not put fitness/rss/radio tables in `user-api`. Do not share Postgres
across APIs. New server data is Spring Data JPA + Flyway, not Node `pg`
and not hand-rolled JDBC. OAuth client ACL (`client_id`, redirect URIs) is
database rows, not a hardcoded app list.

## Layout

Everything lives under `apps/<app>/`, shared code included, and the Docker
Compose reverse-proxy gateway in `deploy/`. **Do not read an app inventory from this
file.** The app list, npm workspaces, compose services, aliases, `basePath`, build
scripts, boot jar paths, the compose file, and the Docker-only service aliases all live
in `apps.json` at the repo root; `settings.gradle.kts` and `build.gradle.kts` both derive
from it, so adding an app means editing `apps.json`.

Adding an app also means adding its routes to `deploy/nginx/default.conf.template`, which
is hand-authored and renders to `deploy/nginx/default.conf` on every deploy. Only some
apps carry a `basePath` in `apps.json`; the gateway's location blocks are not derived
from it, so the template is where a new subpath gets wired.

Do not assume a uniform app shape. Some apps put the UI at `apps/<app>/src`, others in
`apps/<app>/app/`, and an app with server data adds `apps/<app>/api/` for the Kotlin API.
Read the app's own `AGENTS.md` for its shape. App-specific facts belong there, not here.

Library `prepare` scripts build `dist/` on install. After changing a package, rebuild it
(`npm run build -w <name>`) or reinstall before consumers pick up the change.

## Commands (run from the repo root)

| Task                          | Command                                                                                                                                                                                                                                      |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Install all workspaces        | `npm install`                                                                                                                                                                                                                                |
| Build all (JS)                | `npm run build` (delegates `--workspaces --if-present`; the Kotlin APIs build via Gradle, not npm)                                                                                                                                           |
| Test all                      | `npm test`                                                                                                                                                                                                                                   |
| Typecheck all                 | `npm run typecheck`                                                                                                                                                                                                                          |
| Lint all                      | `npm run lint`                                                                                                                                                                                                                               |
| Dev server (one app)          | `npm run dev:<app>` for any app with a UI or an API (for example `dev:baseball`, `dev:times-up`, `dev:times-up-api`). The full set is the `dev:*` scripts in the root `package.json`.                                                        |
| Build (entry point)           | `./gradlew buildAll [-Papps=<app...>]`                                                                                                                                                                                                       |
| Build everything, one command | `./gradlew buildAll` (root; JS workspaces + all Kotlin APIs). `./gradlew buildJvm` = APIs only, `./gradlew buildNode` = JS only, `./gradlew checkAll` = API tests/detekt/Jacoco. Add `-Papps=times-up` (or `apps/times-up`) to build one app |
| Deploy compose stack          | `./gradlew deploy [-Pargs="<flags> <app...>"] [-Papps=<app...>]`; builds, renders the gateway, mints certs, then runs compose. Flags are bare tokens (`local`, `remote`, `down`, `status`, `no-build`, `build-only`) inside `-Pargs`.        |
| Format everything             | `npm run format` (prettier --write). Check only: `npm run format:check`.                                                                                                                                                                     |
| Verify changed code           | `./gradlew verify -Pchanged` or `./gradlew verify -Pmodule=apps/<app>`. This is the default and the final gate. Scoped runs omit repo-wide secret/dependency scans. Run bare `./gradlew verify` only when the user explicitly asks.          |

Per-app commands run inside the app directory (e.g. `cd apps/baseball && npm test`).

`./gradlew buildAll` builds both sides on the host and `./gradlew deploy` does the deploy.
`-Papps` limits either half to one app. The wrapper is committed, so a fresh clone and
CI use the same Gradle version; `gradlew` carries mode 100755 in git so it is executable
on checkout. The entry points still fall back to `gradle` on PATH when it is absent.

An API-only `-Papps` (`times-up-api`) runs no `npm install` and no JS build. `buildNode` reaches
`npmInstall` only through a real per-workspace task, so a selection with no JS workspace
never pays for the package `prepare` builds. `buildSrc/src/test/kotlin/workbench/GradleChecksTest.kt` asserts both directions and
skips when Gradle is absent.

`apps/baseball` runs @web/test-runner in real Chromium for its widget tests and
Playwright on `:5199` (`headless: true`) for e2e. Fresh machine: `npx playwright install`.
A stale Vite process on 5199 hangs baseball e2e — kill it first.

## Workflow

1. Read this file and the workspace `AGENTS.md`. Deploy the affected app(s) to local Docker first (`./gradlew deploy -Pargs="local <app...>" -Papps=<app...>`), then verify the baseline before changing code.
   Write code directly with the edit/write tools. Do not write Python, shell,
   PowerShell, or TypeScript code that writes or edits code (no generator or
   transform scripts). Scripts that only run tests, builds, or deploys are fine.
2. Work test-first. Write the failing test, run it, and confirm it fails for the
   expected reason. Then make the smallest change that passes. For refactors that
   must not change behavior, pin the current output with a characterization test
   first. Bug fixes and core/data/API/service changes need new or extended tests
   in that workspace.
3. Verify only the workspace you touched: `npm test`, then `npm run build` (or `npm run verify`
   when the app has it). Run `./gradlew verify -Pchanged`, or repeat
   `./gradlew verify -Pmodule=apps/<app>` for each touched module. Do not run bare
   `./gradlew verify`; scoped verification is both the fast check and the final gate.
   Then `git diff --check`. Deploy locally and verify the changed behavior in Chrome when the task touches UI, deploy, or runtime behavior.
4. Dispatch the `review` subagent on the **full uncommitted diff** (including untracked files).
   Fix blocking findings and re-dispatch until `APPROVE`. The reviewer does not edit or commit.
   The reviewer has a small step budget, so a large diff exhausts it before it reaches a verdict.
   When a change spans more than one area, break the review apart: one scoped dispatch per area
   (build tooling, deploy config, each service, the client), each given the files it owns. A
   review that returns no verdict is not an `APPROVE` — re-scope and re-dispatch, and never read
   a step-limited report as consent.
5. Run scoped `./gradlew verify -Pchanged` (or the relevant `-Pmodule` flags) once more
   before finishing. Never run bare `./gradlew verify` unless the user asks for a
   repository-wide scan. After that final scoped verification,
   jev-gate (when required), and `review` returns `APPROVE`, create a conventional commit
   (`feat:`, `fix:`, `chore:`, `test:`, `docs:`, `refactor:`). Stage files explicitly.
   Do not push, deploy, or ship unless the user explicitly asks. When asked to ship: push to GitHub, then deploy to prod (`./gradlew deploy -Pargs="<app...>" -Papps=<app...>`, without the `local` token, unless the user specifies a target). Keep fixing and re-reviewing
   until `APPROVE` before committing. Do not dismiss a blocking failure as pre-existing to avoid
   fixing it; if it blocks a gate, the build, or CI, fix it or escalate with evidence. Never use
   `git push --no-verify`. If the user explicitly overrides (for example, says to deploy or
   commit without `APPROVE`), follow the explicit request and state the override in the summary.
6. `AGENTS.md` files may be
   updated to stay in sync with the code — but never to dodge the work. Do not
   weaken a documented rule or floor instead of meeting it. Change the code
   first, then the docs.
7. Large research: dispatch `explore`. Large self-contained implementation: dispatch `general`
   with a precise spec, then read the diff yourself — do not blindly trust it.

## Filing issues

Agents can and should file issues. A real finding that is not fixed in the
current change belongs in the tracker, not only in chat: a bug you noticed, a
missing test or gate, an infra gap, a stale backlog entry, a design question.

- Search first: `gh issue list --state all --search "<words>"`. If one exists,
  comment the new evidence instead of opening a duplicate.
- One problem per issue. Write for someone starting cold: **Context** (what
  happened, where, file:line and command output), **Scope** (concrete work and
  what is out), **Done when** (a check someone can run). Link related issues.
- Redact secrets, tokens, cookies, and personal data. Never paste `.env`
  values or article payloads.
- Labels: `bug`, `enhancement`, `documentation`, `roadmap` for planned work,
  `explore` for spikes, plus the app label (`times-up`, `silo`, `eightball`).
- Do not file an issue for work you are about to do in this change. File the
  follow-ups you are deliberately leaving behind.
- When the user reports a bug in chat, file it with the fix and put the number
  in the commit subject (`fix(times-up): ... (#123)`) so the commit and the
  issue stay attached.
- When work lands, comment the commit and evidence, then close it or move it to
  review. Before starting an issue, check whether the code already does it: a
  code-complete issue that was never closed is backlog rot.
- `gh issue create --title "..." --body-file <file> --label <label>`,
  `gh issue comment N --body ...`, `gh issue close N`.

## App module vs shared module

Default to an **app-local module**. A Lit custom element is an implementation detail, not a
sharing strategy. `apps/*/src/web-components/` and sloan `app/src/components/` are that
app’s UI — screens, shells, dialogs, lists — not a staging area for shared code.

Give a module its own directory **outside** the app only when **both** are true:

1. Two or more apps already need it, **or** it is headless domain logic with a stable API
   (reducers, parsers, ICS, units) — not a screen.
2. It has no app-specific routing, persistence, copy, or product rules.

Even then it goes under `apps/`, beside the thing it serves. There is no top-level
shared-code root, and creating one is the thing to avoid.

Do **not** extract because it is a custom element, because it “might be reused later”, or
because the folder is named `web-components`. Prefer a function in `src/services/` (or
`src/local-game/`) over a new workspace.

Existing split:

- `apps/user/umbrella` — gateway-wide UI (`wb-apps-button` apps launcher) beside
  the identity service whose profile meta it reads/writes. Vanilla DOM, no Lit:
  consumers include vanilla apps. `client/` stays headless.
- `apps/user/client` — the OIDC/session client, beside the identity service that defines the
  protocol. Two or more apps authenticate with it. Source-only; it exports `src/index.ts`
  and has no build step.
- `apps/sloan/shared/` — contract for that app’s client/server, not a monorepo library.

`packages/` and `libs/` are both gone. Every single-consumer package was folded into its app, and
the genuinely shared ones sit under `apps/` beside what they serve: scorebook and scoreboard
widgets are `apps/baseball/src/widgets/`, and the identity client is `apps/user/client/`. A
shared directory is not a goal in itself — put code with the thing it serves, and keep it
under `apps/` when it outgrows one.

When starting a feature: implement it in the app. Extract on the second consumer, not the first.

## Agent tools (Python)

Python 3 is the language for tools **you** write to get work done: one-off analysis, fixture
generators, data munging, log scraping, experiments. Prefer the stdlib. Do not add Python as
an app runtime or a workspace dependency.

- Do not reach for Node, bash, or PowerShell for a new helper unless you are extending an
  existing npm/build script (e.g. `scripts/*.mjs`, `stamp-sw.mjs`, `write-sw.mjs`).
- Scratch scripts stay out of the repo unless the user wants them kept. Kept helpers go in
  root `tools/` as `.py` files, not inside an app.

## Shared conventions (Vite + Lit)

Applies to Vite + Lit apps and the `web-components` Lit package. Sloan
documents its own exceptions (decorator-free Lit, “no comments unless asked”).
`vertical-scroll-component` is vanilla DOM, so the Lit rules do not apply to it.
Pure `*-core` packages follow TypeScript, formatting, comments, and workflow
only — not Lit/CSS/PWA.

Aim for custom-element classes under 300 lines. the `verify` Gradle task enforces 500
as a hard ceiling, not a target. When an element grows, move handlers and DOM
builders into sibling modules that take the element as a narrow host interface;
do not split one cohesive template into unrelated files.

the `verify` Gradle task also enforces at most 10 direct TS/JS files in any one
folder under an app `src`, `test`, `scripts`, or `e2e` tree. Split by domain
subfolder; do not grow a flat folder past the limit.

Never solve the ceiling by compacting lines, and never create a `*-helpers.ts`
grab bag. TypeScript interfaces cannot carry implementations, so the shared-host
alternative is an abstract class with default methods (or a mixin):
`class OrganizeView extends OrganizeViewBase`. Otherwise fold the function into
the module that owns it, under a domain name (`source-list-drop.ts`,
`organize-view-dom.ts`). Existing `*helper*` files are migration debt, not
precedent.

- Prefer interface-based design to a shared utility module for behavior that
  shares host state or lifecycle. In TypeScript that means a small interface
  plus an abstract class carrying the default methods, or a mixin; in Kotlin it
  means an interface with default method bodies. Stateless logic stays a
  standalone function with explicit dependencies, as above. Name the
  abstraction for its domain role (`OrganizeViewBase`, `DropTarget`), not for
  its mechanics (`*Helpers`, `*Utils`).

### TypeScript

- Strict on the set in `apps/sloan/tsconfig.base.json`. Keep every workspace tsconfig on that set.
- TypeScript version pins live in the workspace `package.json` files. Root `ttsc` and `vite-plugin-dts` are
  verified against that line (`npx ttsc --version`, full `npm run build`).
- Erasable-only syntax: no enums, namespaces, or parameter properties. Declare fields
  explicitly and assign them in the constructor.
- Client: `target: ES2022`, `moduleResolution: bundler`; `.ts` import specifiers are allowed where `allowImportingTsExtensions` is on.
- Node APIs (`server/`): `module: NodeNext`, `.js` specifiers in compiled output.
- Prefix unused params with `_`. Type-only imports: `import type {X} from '...'`.
- Do not use `el` as an identifier or DOM-helper name in TypeScript. Use `element`, `node`, or a descriptive name.
- Exact optional fields (`field?: T`); never `string | undefined` where `?` works.
- `as const` when a narrower literal is wanted. `override` on Lit lifecycle methods.
- No `any`. Do not use `!` to silence the compiler (tests may, for fixture access).
- Prefer standalone functions over methods for stateless behavior. Pass dependencies
  explicitly (`renderRow(host, item)`) instead of attaching behavior to an object
  (`host.renderRow(item)`). Reserve methods for lifecycle behavior and operations
  that depend on encapsulated instance state.
- Name meaningful literals instead of scattering them: storage keys, event names,
  limits, thresholds, timings, and repeated status strings are module constants
  (`SCREAMING_SNAKE`), not bare strings or numbers at the use site. Comment any
  constant whose value is a heuristic. This mirrors Detekt `MagicNumber` on the
  Kotlin side; there is no lint equivalent here, so hold the line in review.
- Return cleanly: build the result in a named local, then `return` the variable.
  Do not construct objects or arrays, or chain calls, directly in a `return`
  statement — a plain functional call (`return renderRow(...)`) is fine. Every
  path in a value-returning function returns a value explicitly; bare `return;`
  is only for early exit from `void` functions.

### Formatting

- Layout is config, not prose: root `.prettierrc.json`, `.editorconfig`, `.gitattributes`. Run `npm run format`. Do not restate those settings here.
- `oxlint` owns correctness.
- Underscore separators in large numbers (`30_000`). Ternary chains for small conditionals; early-return guards.

### Naming

- camelCase functions/vars, PascalCase types/classes, SCREAMING_SNAKE module constants.
- Kebab-case custom elements, CSS classes, and CSS custom properties. App-specific element prefixes live in that app’s `AGENTS.md`.
- Component events: kebab-case strings; dispatch helpers named `emit*` (`emitClose`).
- Where TanStack Query is used, query-key factories take a `*Key` suffix (`articlesKey`).

### Lit

- `@customElement('prefix-name')`, `@property()` for public API, `@property({attribute: false})` for object/boolean props, `@state() private` for internal state. Two apps depart from the decorator: sloan is decorator-free throughout, and baseball's app shells register with `customElements.define` rather than `@customElement` — both work, and the app's own `AGENTS.md` says which to use. Check it before adding one. A plain field is not reactive - anything the template reads must be `@state()` or a property. Drop `private` (keep `@state()` on reactive fields) only for members shared with sibling modules through a host interface - Lit reactivity requires the declarations to stay on the element, and `noUnusedLocals` flags class-unread privates.
- `static override styles = unsafeCSS(styles)` with `import styles from './x.css?inline'`.
- Private fields after decorators, typed explicitly.
- Lifecycle: `willUpdate` for prop changes, `updated` for DOM side effects, `connectedCallback` / `disconnectedCallback` for listeners (always remove on disconnect). Abort in-flight timers and loops on disconnect. Do not close over the app store from a helper that can outlive the element.
- `ref` callbacks must have stable identity (arrow-function fields). Inline arrows re-fire every render and can reset scroll.
- `declare global { interface HTMLElementTagNameMap { 'prefix-name': Name; } }` at the bottom of every component file.
  The `verify` task warns on component files missing it (backlog-tolerant).
- Events: `new CustomEvent('name', {detail, bubbles: true, composed: true})`.
- Templates: 6-space indent, `.checked=${...}`, `@click=${this.emitX}`, ternaries inside `${...}`.
- Do not build a whole view as one `return html` template with a pile of `${}` substitutions. Each template binds a few values at most; split sections into child components or small render helpers. One giant interpolated template is the thing this rule exists to stop.

### CSS

- Plain CSS, kebab-case classes, no nesting.
- Theme via CSS custom properties on `:root` / `[data-theme='...']`. Components use `var(--...)`, never hardcoded colors.
- Honor `prefers-reduced-motion`.
- Styles live in a `.css` file imported with `?inline`, not in a `css` template inside the `.ts`. `unsafeCSS` takes a `string`, so neither `tsc` nor the bundler inspects it. `prettier` does parse it, so the `verify` task fails a malformed stylesheet before it ships — what nothing catches is a selector that matches nothing, or a property that does nothing.

### Accessibility

Target WCAG 2.1 AA. The baseball app audits both of its screens with `axe-core`
through `@axe-core/playwright`, in `apps/baseball/e2e/accessibility.spec.ts`. An
axe violation fails `npm run test:e2e`, in the real app against the real theme.
No other app has an audit, so the rules below are on you until one does.

- Every `<img>` carries `alt`. Use `alt=""` for decorative images, never omit it.
  The `verify` task warns on img tags without `alt=` outside scripts/tests.
- `target="_blank"` carries `rel="noopener noreferrer"`. The `verify` task fails
  when a `_blank` anchor line lacks `noopener`.
- Every `unsafeHTML(...)` has a `// sanitized:` or `// generated:` note naming where its
  markup came from. The note goes above the `return` when the call sits inside a
  template literal, or it becomes visible text. The `verify` task fails when the note
  is missing within the four lines above the call.
- A click handler on a `div`, `span`, `li`, or `tr` is not reachable by keyboard. Use a
  `<button>` or `<a>`, or give it a role, a `tabindex`, and a keydown path.
- The axe audits cannot catch that rule. `click-events-have-key-events` reads the
  `onclick` property, and a Lit `@click` binding compiles to `addEventListener`, so an
  audit is blind to every handler written the Lit way. A reachability check runs with
  the tool tests and warns about the rest; it warns rather than fails, because a
  hard failure over a standing backlog just moves the backlog into an allowlist.
- When a handler really is pointer-only, say so next to it: a `pointer-only:` comment
  on the line or directly above, in whichever comment syntax reaches the markup — `//`
  in script, or an HTML comment inside a Lit template. A bare marker with no reason does
  not suppress, and an explanation separated from the handler by intervening code does
  not reach it. `role` and `tabindex` are necessary but not sufficient; the key path is
  the actual fix, so a pointer-only affordance needs its alternative stated too.
- A scrollable region needs `tabindex="0"`, or it cannot be scrolled from the keyboard.
- Every control has an accessible name: visible text, `aria-label`, or `aria-labelledby`.
  Icon-only buttons need the label, since the icon is not a name. A dense grid is not an
  excuse; a label per control reads better than a caption nobody associates.
- Label every form control, with `<label for>` or `aria-label`.
- Never remove a focus outline without replacing it with a visible `:focus-visible` style.
- Dialogs and overlays: `role="dialog"`, `aria-modal="true"`, a labelled title, focus moved
  in on open, and focus returned to the trigger on close.
- Heading levels increase by one. A component that is the first thing on a screen starts at
  `h2`, not `h3`.
- A theme token that carries white text has to be dark enough for 4.5:1. No text colour
  reaches 4.5:1 on a mid-bright brand colour, so a readable variant is a separate token
  from the decorative one.
- Page content sits in a landmark, and there is exactly one `main`.

### Comments

- JSDoc (`/** */`) on non-obvious functions: the _why_ and tradeoffs, not the what.
- Comment magic numbers and heuristics. No boilerplate or self-explanatory-line comments.

### Data, purity, safety

- `src/services/` is pure and testable: no DOM or component imports. Domain math that already
  lives in a `*-core` package stays there — do not copy it into the app. New packages follow
  **Shared package vs app module** (second consumer, or headless domain — not the first screen).
- Persistence goes through `src/db/` (or the app’s store module), never raw IndexedDB in components.
- **Postgres is Kotlin JPA (or Python), not TypeScript.** One database per service, and
  the `DATABASE_URL` each API receives at run time is the record of which database it
  owns — read it there, since a database name need not match its service name. New tables
  are Spring Data `JpaRepository` + Flyway. Do not grow Node `pg`. Do not merge product
  schemas into `user-api`. IndexedDB in the browser is fine.
- Floating promises: `void` plus `.catch(...)`. IndexedDB writes await `tx.done`. Multi-store writes use one transaction.
- Async work is owned by the UI object that started it (`AbortSignal` + `isConnected`). Headless helpers must not run a loop against the shared game/store. After every `await`, recheck mode and that the element is still connected.
- Untrusted URLs (`href` / `src`) pass through `safeUrl()` (app or `vertical-scroll-component`).
- Do not log tokens, secrets, or raw sample/PII payloads.

### Logging

User-wide JSON-stdout rules apply to every API service — that is, every compose service
that serves JSON. One line per event; `service` is the compose/process name.

- Honor inbound `X-Request-ID` (or `traceparent`); generate a UUID if missing; echo it
  on the response. Pass that id through poller/scheduler work derived from the request.
- HTTP: one `info` line per request (`method`, `path` without raw query, `status`,
  `duration_ms`). `error` with `err` on 5xx. Startup/listen is `info`.
- `LOG_LEVEL` from the environment. Do not log article bodies, feed XML, Health
  Connect samples, or Authorization cookies.
- Lit apps stay on `console` in the browser. Do not add a telemetry pipeline from the client.

When adding or changing API error paths, emit JSON lines as above instead of
bare `console.error(err)`. A local 20-line helper is enough; do not add pino
or a shared logging workspace until a second language needs the same code.

### PWA

- Manifest + icons in `public/`. Paths are base-relative (`%BASE_URL%` / `import.meta.env.BASE_URL`) so subpath deploys work.
- Never edit `dist/sw.js`. times-up generates it from `scripts/sw.template.js` via `write-sw.mjs`; most others stamp a cache version with `stamp-sw.mjs`.

## Kotlin

- `allWarningsAsErrors` on every API module. Fix the warning instead of suppressing it.
- Prefer Jakarta EE APIs over Spring equivalents wherever a Jakarta analog exists; use Spring types only where no Jakarta analog exists (DI, scheduling, Security, Spring MVC) or Spring Data repositories, which sit on JPA.
- Explicit types on `const val` declarations. No `explicitApi()` on internal services.
- `-Xjsr305=strict` plus progressive mode on every API module.
- Detekt floors live in each API's `detekt.yml`. Split rather than suppress.
- Prefer interfaces with default method bodies over helper objects for
  behavior that two implementations share and that reads their contract state.
  Keep the default implementation next to the contract. Pure stateless logic
  can stay a top-level function.
- Coverage floor is **80% lines** on every API module and **80% branches**,
  except modules that declare a lowered branch floor in their
  `build.gradle.kts` - read each module's file for its number.
  `check` enforces both (`jacocoTestCoverageVerification` for lines,
  `jacocoBranchCoverageVerification` for branches, each with the same
  class filters); `test:coverage` renders the HTML/XML report without the gate.
  Each API declares its own `jacocoExcludes` in its `build.gradle.kts`, and the sets
  differ, so read that list rather than assuming one. They cover the code that needs a
  database or a booted server and is not unit-coverable: the JPA `persist` and `db`
  layers, the data-source and store config, the JPA store implementations, and the
  `main()` entry point. Slice tests cover those paths through fakes.

## API versioning

First-party APIs are versioned with a request header, not URL prefixes.
Every data route requires `X-Api-Version: 1`. `/healthz`, `/readyz`, and
`/oauth/*` stay unversioned: probes, browser navigation, and stock JWT
fetchers cannot send custom headers.

- Kotlin: `headers = ["X-Api-Version=1"]` on each mapping. Once past security,
  a missing or wrong version answers 404, like an unknown route.
- TypeScript clients send the header on every API fetch. Centralize it in the
  app's fetch helper (`services/api.ts`, `lib/api/api.ts`).
- Kotlin APIs declare `headers = ["X-Api-Version=1"]` on each data mapping.
- Breaking version changes update consumer and API together. No compat shims.

## Verification

- Work GitHub issues in two passes. Pass 1: code the issue. Pass 2: verify the coded change in the browser (Chrome DevTools MCP against the deployed app) and code the fixes that verification finds before marking the issue completed. Record the URL and observed state on the issue.
- Workspace `npm test` then `npm run build` must pass before finishing.
- Unit tests cover pure logic (services, parsers, reducers, domain math). No sleeps, no real network, no CPU-spin waits, and no blocking disk waits in unit tests; use fakes.
- `./gradlew verify -Pchanged` passes before finishing. It owns the full tool list; `-Pfix` applies the formatters.
  Use `./gradlew verify -Pmodule=apps/<app>` for one module, repeat `-Pmodule=` for
  several modules, and combine it with `-Pchanged` to narrow further. Scoped runs check only
  the selected files and affected npm workspaces; they omit repo-wide secret and dependency
  scans. Do not run bare `./gradlew verify` unless the user asks for a repository-wide
  scan. Tools come from the `ops-scripts` installers.
- the `verify` task ratchets `return html` counts against `tools/return_html_baseline.json`:
  no file may exceed its baseline. Convert returns to named locals and shrink the
  baseline in the same change; never raise it.
- A doc-rot guard runs with the tool tests (`gradle toolTests`, buildSrc JUnit). It checks the claim shapes that rot most
  often here — a backticked path, an `npm run` script, a Gradle task, and an app or
  package count — against whatever derives each one, so a stale claim fails instead of
  misleading. Git decides which paths are generated, so build output and a clean clone
  both pass. Bare filenames, directories, and extensionless files are not checked. When
  it fails on a claim you just wrote, the claim is wrong: fix the doc or the code, but
  never widen the check to make it pass.
- Coverage floor is **80% lines/branches/functions/statements** on every measured
  workspace, and each one owns its own gate: Jacoco line and branch verification in a
  Kotlin API's `build.gradle.kts`, coverage thresholds in that workspace's Vite or vitest
  config, and `wtr` thresholds in `apps/baseball/web-test-runner.config.js`.
  Read the gate where it is configured rather than trusting a list here. Several
  workspaces sit below the floor today
  (untested entry points, Lit shells, branch tails) — raise uncovered areas to
  meet it; exclude only harness-mismatched entry files with a comment saying why.
  Kotlin gates are enforced by `./gradlew checkAll`, not by npm: the API
  workspaces are npm workspaces only so their scripts resolve, and `buildJvm`
  builds their boot jars. JS `npm test` runs unit
  tests without coverage; run `test:coverage` in the JS workspace you touched
  when changing covered logic.
- Smoke tests (`scripts/smoke.ts`, `db-smoke.ts`, …) cover pure logic — extend them when touching those modules.
- API/schema changes that boot Postgres need assertions in that service's own JUnit and
  Flyway tests. Do not add a Node integration script for new server data: the Node
  servers were replaced by Kotlin APIs, and each API's database is exercised through
  that service's own tests.
- Library changes need tests in that package (`scripts/smoke.ts` or co-located `*.test.ts`).
- Secrets: `gitleaks detect` when touching auth, env, or API code.
- Dependencies: `osv-scanner -r .` or `npm audit` on lockfile changes.
- Structural hunt: `ast-grep` (`sg`) for `unsafeHTML`, concatenated SQL, and `eval`.

## Secrets and environment

User-wide rules apply (never commit/push `.env`; examples only in git). This repo:

- Root `.gitignore` already drops `.env` and `.env.*` and keeps `!.env.example`. Do not weaken that.
- **Deploy secrets:** `deploy/.env` copied from `deploy/.env.example` (Postgres). Compose reads it at run; it must never land in an image layer.
- **Sloan app** needs no env file; provider config lives on `sloan-api`.
- **Calendar OAuth** stays in the browser (localStorage), not in `.env`.
- `APP_BASE_PATH` is public and baked at **host** Vite build (`gradle buildAll`) — not a secret, not a reason to commit `.env`.
- Do not log tokens, secrets, or raw sample/PII payloads.

Before commit: staged files must not include `.env` / `.env.*` except `.env.example`.

## Git and monorepo rules

- Gitflow (lite): `develop` is the default branch, the integration line, and the deploy line — feature branches come off `develop`, PR back into it, and deploys build from `develop`. Do not merge to `main`; it is retired and receives no merges.
- Work in the main checkout (`C:\Users\tony\projects\webapp-workbench` on this machine); branch there. Do not create git worktrees. On a fresh clone run `npm install`, then `./gradlew buildAll` before `./gradlew deploy`; compose image builds copy app `dist/` dirs and JVM boot jars that are absent until built. `deploy/.env` stays in the tree, untracked (never commit it).
- Do not edit root `package.json` workspace globs without checking every app still installs.
- Do not reintroduce per-app `package-lock.json` files; the root lockfile is authoritative.
- Keep `deploy/` at the repo root; compose build contexts assume the repo root.
