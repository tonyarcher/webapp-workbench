# Times Up

Times Up is a private feed reader and daily briefing app. The `app/` half is a Vite + vanilla TypeScript UI. The `api/` half is a Kotlin JSON API and feed poller. `AGENTS.md` has the product rules; `app/AGENTS.md` and `api/AGENTS.md` have the half-specific rules.

- `OVERVIEW.md` explains the product, architecture, data flows, and operations.
- `FEATURES.md` records shipped features and partial-feature follow-ups.
- `PORTABLE_INTERESTS.md` documents the interest archive/report schema.
- `DB_SCALE_PLAN.md` records the storage rule, measurements, and scale triggers.
- `MOONSHOT.md` and `VIEW_PLAN.md` link to the GitHub backlog.

## Core rules

- Readers sign in through `user-api` (OAuth2 Code + PKCE). There is no anonymous access, and the API identifies a user from the JWT `sub`.
- The API owns the feed pool: one row per URL, fetched once. Per-user reading state lives in subscriptions and folders, not in a per-reader fetch.
- Article text is a one-time input. Extractors learn topic keys and evidence into their own tables; no feature re-reads a body or full excerpt at request time.
- Bodies and full excerpts live in the object store when configured and are fetched only when a reader opens an article.
- The poller and every extractor stop on application dispose.

## Views

Read the route table in `app/src/router.ts`; the sidebar is the navigation. The app includes capped Today sections, a learned Interesting view, generated Frontpage editions, three-tier Brief, full-text search with operators and saved searches, keyword alerts, Feed health, boards, saved-for-later, focus sessions, catch-me-up, listen queue, coverage balance, and an installable PWA shell.

Article rows show a one-line heads-up cue from learned metadata (unread, worthy/interest, cluster growth/label, affinity). The list sort control includes `Need`, which ranks by a deterministic blend of those signals and recency decay over the newest 400 in-scope articles.

The API exposes versioned data routes. `/healthz`, `/readyz`, and the root discovery endpoint stay unversioned.

## Help and exports

Press `?` in the list or in the open article for the in-app help dialog. Organize offers OPML, a versioned JSON archive, and a line-separated text mirror. Import accepts OPML, library archives, Google News lists, and portable interest reports.

## Run

Use `./gradlew deploy -Pargs="apps/times-up" -Papps=apps/times-up` for both halves. Dev and test scripts live in each half's `package.json`; the API's canonical check is Gradle, not npm.
