# Times Up overview

Times Up is a private feed reader and daily briefing app. It combines a global feed pool with per-user reading state, learned article metadata, weighted interests, and extractive Jev judgments. The product is a web app first: installable PWA, responsive reader UI, and a separately deployed Kotlin API.

Read `FEATURES.md` for the shipped feature inventory. Open product work lives in GitHub issues labeled `times-up` and `moonshot`.

## Product shape

### Reader surfaces

- **All, folder, and feed lists** support newest, oldest, and hot ordering, virtualized rows, bulk actions, keyboard shortcuts, and an article panel.
- **Today** presents a capped, folder-organized daily reading plan with per-folder controls.
- **Interesting** learns a private word map from stars, reads, dwell, shares, summaries, and negative signals. A strictness slider controls its automatic threshold.
- **Frontpage** builds generated editions from existing article metadata and cited excerpts.
- **Brief** offers minute, five-minute, and deep tiers, overnight cluster deltas, and drill-down from briefing sections to source rows.
- **Search** supports feed, folder, author, date, state, media, read-time, and interest operators. Saved searches can become sidebar rows and alerts.
- **Alerts** list matching unread rows and can start a ready focus session.
- **Saved for later** is a dedicated queue with local snapshots that survive server sync.
- **Boards** provide named collections with ordering, notes, search, and OPML export.
- **Focus sessions** build bounded queues with a timer, progress, and an explicit done decision.
- **Catch me up** fills a short reading budget and offers scoped undo.
- **Listen queue** uses device text-to-speech for briefing excerpts and highlights, with rate and sleep controls.
- **Coverage balance** computes local outlet breadth and broadening nudges.
- **Feed health** groups feeds by health state, shows recent volume and age, and supports explicit removal.

### Personalization and ranking

- Article extractors write topic keys, evidence, scores, and connector provenance once. Request-time features read that metadata instead of re-reading bodies.
- Mute rules support keywords and phrases with title/body scope, folder scope, a test-drive preview, undo, and server synchronization.
- Topic clustering groups related stories with stable ids, growth, and member sets.
- Row highlights and why-this-row explanations are extractive and cached.
- Interests imported from Google News topic/source lists become weighted per-user records. They influence matching, promotion, highlights, search, and daily views without creating a subscription for every follow.
- Source candidates resolve through a bounded, rate-limited publisher resolver. Feed discovery and approval stay explicit.
- Topic sensors register a bounded set of Google News search feeds as ordinary feeds in the global pool.
- The promoted-today lane combines interest matches, Jev importance, corroboration, coverage guards, mute vetoes, and typed reason chips.
- Feedback and decay adjust interest weights without deleting records.

### Organization and portability

- Folders, feed membership, saved searches, alerts, boards, saved articles, and reading state are per user.
- OPML remains the standardized feed interchange format.
- The library archive has versioned JSON and line-separated text forms. It carries folders, feeds, saved searches, mute rules, and portable interest reports.
- Portable interest reports include manual-edit timestamps, feedback state, source candidates, skip dispositions, and conflict-aware re-import.
- Organize includes an import workbench with per-row accept/skip/override, bulk actions, filters, keyboard navigation, progress, partial results, cancellation, and restart-safe due times.
- Markdown citations, quote cards, provenance export, and notes-app exports support Obsidian, Notion, Bear, and generic Markdown.

### Browser and integration surface

- The PWA captures the install prompt, onboards notification permission, delivers alert and briefing notifications, updates the app icon badge, and routes notification actions.
- Background sync uses the service worker without a resident browser process.
- Browser settings include quiet hours and platform/privacy controls.
- OS share-target receiving opens a subscribe-or-save flow before the service worker is installed.
- The MCP server exposes read-first library, search, article, provenance, interest, and promotion tools. Write tools require explicit client consent and per-call confirmation.

## Architecture

### Client: `app/`

- Vite and strict TypeScript.
- Vanilla custom elements and DOM builders. No Lit templates and no `html` tagged templates.
- `src/services/` holds pure domain logic and API clients.
- `src/db/` owns IndexedDB persistence and migrations.
- TanStack Query owns server-cache keys and invalidation.
- The service worker caches the application shell and supports background sync.
- User identity comes from `user-api` through OAuth2 Code + PKCE. The client stores tokens locally and clears local data on sign-out or session death.

### API: `api/`

- Kotlin and Spring Boot.
- Postgres with JPA entities and versioned Flyway migrations.
- One global feed row per URL, fetched once. Subscriptions, folders, article state, affinity, interests, and promotions are per user.
- JSON request/response API. Data routes require `X-Api-Version: 1`; probes and OAuth routes remain unversioned.
- JWKS authentication validates `user-api` access tokens. There is no anonymous Times Up data path.
- JSON stdout logs carry request ids, counts, timings, and stable event names. Tokens, payloads, labels, and raw URLs stay out of logs.

### Workers and scheduled work

- The feed poller uses bounded concurrency, per-feed backoff, conditional requests, and a stop-on-dispose lifecycle.
- Article extractors write topic keys and evidence asynchronously.
- Interest imports run in resumable chunks with persisted offsets.
- Source resolution uses a dedicated single-thread worker, fixed-window rate limits, minimum request delay, backoff, and permanent host/feed caches.
- Body and excerpt offload, purge, storage pressure, and cluster rebuild jobs are bounded and stoppable.

### Storage tiers

- Hot article metadata and per-user state stay in Postgres.
- Full bodies and full excerpts move to an S3-compatible object store when configured.
- List and briefing reads use narrow metadata/excerpt projections.
- Opening an article fetches its body on demand. A missing cold object degrades to no body without breaking the article row.
- `DB_SCALE_PLAN.md` records the scale triggers, migration history, and manual reclamation steps.

### Decision model

Jev is the only decision model. It classifies, scores, triages, and selects existing rows or excerpts. The app does not generate free-form summaries, answers, or paraphrases. Model keys stay server-side, quotas are shared, and fallbacks remain deterministic.

## End-to-end flows

### Subscribe and ingest

1. The reader pastes a feed/site URL or imports OPML.
2. Discovery uses the pinned-HTTP `PageFetcher` and `FeedFetcher` seams.
3. The API creates or reuses the global feed row and the reader's subscription.
4. The poller fetches conditionally, normalizes RSS/Atom/JSON Feed, and deduplicates articles.
5. Extractors write topic keys, evidence, scores, and provenance.
6. List reads return metadata. Body reads happen only on open.

### Interest import and promotion

1. The reader pastes or uploads topic/source lists.
2. The pure client parser normalizes, deduplicates, quarantines, and builds a review model.
3. Apply sends only approved rows. Quarantine overrides become explicit manual interests.
4. The API persists a batch fingerprint, payload, offsets, counters, and candidate due times.
5. The resolver finds publisher hosts and feed URLs through rate-limited safe fetches.
6. The reader approves source feeds through the existing subscribe path.
7. Interest matching joins recent article keys, source ids, hosts, and titles.
8. Jev scores bounded candidate batches. Mute and coverage guards run before the promotion lane is cached.
9. Feedback changes weights; decay sunsets unused interests.

### Reading and feedback

1. A list row exposes metadata, highlights, and a typed reason.
2. Opening an article tracks progress and fetches the stored body if needed.
3. Stars, reads, dwell, shares, summaries, dismissals, and negative signals update local learning or interest weights.
4. Alerts, saved searches, boards, and focus sessions reuse the same article rows and actions.

## Safety and privacy boundaries

- All outbound HTTP uses public-DNS validation, redirect caps, timeouts, byte limits, and robots policy where configured.
- Untrusted HTML is sanitized before render. URLs are validated before navigation or embedding.
- Source feeds are never auto-subscribed by an import. Approval is explicit and idempotent.
- Cancellation stops future work without deleting discovered candidates.
- No feature reads article bodies on list or ranking paths.
- No cross-user reading graph or anonymous trend collection exists today.
- Secrets stay in deployment environment files or server-side secret storage. They never enter the client bundle or logs.

## Operations

From the repository root:

```sh
./gradlew buildAll -Papps=apps/times-up
./gradlew deploy -Pargs="remote apps/times-up" -Papps=apps/times-up
./gradlew verify -Pmodule=apps/times-up
./gradlew checkAll -Papps=times-up-api
```

Production probes:

```sh
curl -k https://thinkpad.lan/times-up/api/healthz
curl -k https://thinkpad.lan/times-up/api/readyz
curl -k https://thinkpad.lan/times-up/
```

## Documentation map

- `README.md` — entry points and quick commands.
- `FEATURES.md` — shipped feature inventory and partial-feature follow-ups.
- `PORTABLE_INTERESTS.md` — interest archive/report schema and conflict rules.
- `DB_SCALE_PLAN.md` — storage architecture, measurements, and scale triggers.
- `AGENTS.md`, `app/AGENTS.md`, `api-blood/AGENTS.md` — enforceable project rules.
- GitHub issues labeled `times-up` and `moonshot` — unfinished product work.
