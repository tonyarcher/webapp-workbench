# Silo moonshot: high-value memory, small footprint

A working wishlist for the source databroker in `apps/silo`. Each item is a
work order: promote it to a GitHub issue, build it, and mark it shipped here.
Open work is tracked in labels `silo`, `moonshot`, and `eightball`; this index
is the map, the theme files under `moonshot/` are the territory.

Silo began as the source databroker split out of Times Up (#519): global feed
and article metadata, imported once and read by many. Its second role is the
hard per-user interest broker (#595), where Times Up publishes a bounded
interest snapshot and Eightball reads it to shape the Wire.

Real users now exist in that path: Times Up publishes snapshots and Eightball
consumes them. The next arc is not "ingest everything so the broker knows
more." It is the opposite: **make Silo the small, high-value shared memory
behind the workbench**, with Eightball as its first-class consumer, by storing
only what measurably improves the reader's list and deleting everything else.

## The storage rule

Every theme and slice obeys one rule: **low-noise storage for low storage
overall.**

- **High-value derived metadata only.** Bounded interest snapshots, compact
  feedback aggregates, and the slim recent article window picks actually use.
- **No raw history.** No append-only event log, no revision archive, no old
  snapshots. Replace or upsert current state.
- **No body-adjacent data.** No article bodies, summaries, or excerpts in
  Silo (see #599). Titles, links, dates, and bounded reasons are enough.
- **No fediverse mirror.** Eightball keeps Lemmy, PieFed, and Mastodon posts in
  its local IndexedDB. Silo never becomes a second copy of them.
- **No product state.** Subscriptions, read states, boards, highlights, and
  local mutes stay in their owning app. Times Up remains the interest editor.
- **Bounded by construction.** Every per-user list, batch, query window, and
  response has a named cap. Every table has a retention policy.
- **Measure the footprint.** Budgets and row/byte counts are exposed through
  the token-guarded stats endpoint, and slices that change storage must state
  the direction of the number.

## How to read an item

**Why** is the product or footprint value. **What** is the shape of the change
(never a line-by-line spec; the issue carries that). **Half** says where the
code goes: `api` for the Silo Kotlin service and Flyway migrations,
`eightball` for the client, `companion` for `apps/eightball/api`, `times-up`
for the publisher or import side, and `deploy` for compose, env, and docs.
**Effort** is a rough size (`S` under a day, `M` two to four days, `L` one to
two weeks, `XL` three weeks or more). **First test** names where the assertions
land, in the existing styles: Silo MockMvc/service tests under
`apps/silo/api/src/test/kotlin/siloapi/` and Eightball smoke or DOM tests under
`apps/eightball/scripts/` and `apps/eightball/test/`.

## Theme map

| Theme                                        | File                                                                 | The job in one line                                                                          |
| -------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| A. Lean library (#642)                       | [moonshot/a-lean-library.md](moonshot/a-lean-library.md)             | Prune the article window, slim payloads, and dedupe feed rows.                               |
| B. Interest graph without history (#639)     | [moonshot/b-interest-graph.md](moonshot/b-interest-graph.md)         | Cap per-user snapshots and replace the raw signal log with compact aggregates.               |
| C. Quiet feedback loop with Eightball (#641) | [moonshot/c-eightball-bridge.md](moonshot/c-eightball-bridge.md)     | Opt-in coarse feedback through the companion; local mutes stay local; Wire reads slim state. |
| D. Budgets, trust, and footprint (#640)      | [moonshot/d-footprint-trust.md](moonshot/d-footprint-trust.md)       | Stats and budgets, scoped writer tokens, per-user delete/export, bounded queries.            |
| E. Zero-footprint Eightball contract (#643)  | [moonshot/e-eightball-contract.md](moonshot/e-eightball-contract.md) | Capability probe, shared fixtures with forbidden-field checks, and legacy cleanup.           |

Root container: #644.

## The vision: a smaller broker that knows more

You open Eightball's Wire signed in through user-api. Silo returns a bounded
interest context (top interests, mutes, a handful of lane refs) and a slim set
of recent picks with short reason codes. No article body, summary, excerpt, or
fediverse post crosses the wire, and no fediverse post was ever pushed to Silo.
The Wire keeps Eightball's local story chain, sliders, fresh salt, and 3-page
brake; Silo only supplies the small high-signal layer it already owns.

You tap "less like this" once, and only because you turned on "improve picks".
The companion batches one coarse key and sends it server-side with its scoped
token. Silo upserts a single aggregate row for that interest key. There is no
event row with your post title or URL to keep, grow, or leak. A weekly prune
drops articles past the pick window and feeds that went quiet; stats shows the
row count going down. When you ask to delete your account data, one call removes
every per-user row and leaves the shared library alone.

The reader gets a smarter list without the broker turning into an archive, a
tracker, or a second social graph. That is the product: the least storage that
still makes Eightball feel like it knows what you care about.

## Where we stand

Read from the code, not from memory:

- `silo-api` is a Kotlin/Spring service with its own Postgres database. V1
  holds the global `feeds` and `articles` library
  (`apps/silo/api/src/main/resources/db/migration/V1__silo_schema.sql`).
  V2 adds hard per-user `interest_nodes`, `interest_signals`,
  `interest_mutes`, `source_refs`, and `interest_contexts`
  (`apps/silo/api/src/main/resources/db/migration/V2__interest_graph.sql`).
- Read routes: `/feeds`, `/articles?feedId=`, `/articles/recent`,
  `/articles/picks`, `/articles/{id}` in `ArticleController` and
  `FeedController`; `/interests/aggregated` in
  `AggregatedInterestsController`; `/users/me/interest-context` in
  `InterestContextController`. Write routes: token-guarded
  `POST /internal/import` and `PUT /internal/users/{userId}/interest-context`
  through `TokenGuard` with the single `SILO_TOKEN`.
- Times Up publishes a best-effort snapshot from
  `apps/times-up/api/src/main/kotlin/timesupapi/silo/SiloInterestPublisher.kt`:
  enabled interests, muted keys, and bounded lane source refs, with no body,
  summary, or excerpt.
- Eightball reads Silo picks and context client-side in
  `apps/eightball/src/services/canonical/silo-context.ts` and
  `apps/eightball/src/web-components/wire-view/`, applying mute veto, bounded
  affinity boost, lane seeds, and its story chain, with aggregated/local
  fallback.
- The Eightball companion (`apps/eightball/api`) handles capabilities,
  settings sync, and Jev wire rank. It is not connected to Silo yet and holds no
  Silo token.
- The current article read model still returns `summary`, `excerpt`, and
  `image`; the body-free contract cleanup is #599. Topic clusters are #594.

Honest gaps, which the themes above exist to close:

- Before A1 the library had no retention lifecycle: old articles and dead feeds
  stayed forever, and duplicate feed rows could multiply articles and picks.
  A1 now adds weekly pruning, retention, row caps, and prune counters in
  `/internal/stats`; duplicate feed cleanup is A4.
- `interest_signals` rewrites one snapshot row per current interest on every
  publish (replace clears a user's prior rows first, so it is not append-only)
  and nothing reads it. It duplicates `interest_nodes` with no value, and
  adding raw feedback events would make that noise worse.
- Context writes validate field lengths but do not cap list sizes or serialized
  snapshot bytes, and every publish replaces the whole snapshot with no
  revision check.
- Eightball feedback has no path into Silo, and there is no explicit rule that
  local mutes stay local. The companion could become a writer, but only for
  coarse feedback, never for post metadata.
- `GET /internal/stats` only reports prune counters and active caps; there is
  no full table/row/byte footprint report, no scoped/rotating writer tokens,
  and no per-user delete or export path.
- Silo, Times Up, and Eightball contract shapes have no shared fixtures that
  forbid body or raw-event fields.

Already tracked in the same arc: #594 topic clusters (judge it against the
storage rule: derived, rebuildable, and bounded), #595 broker contract, #596
Silo hard interest graph, #597 Times Up publisher, #598 Eightball consumer, and
#599 body-free broker contract.

## Non-goals

- **No fediverse mirror in Silo.** Lemmy, PieFed, and Mastodon posts stay in
  Eightball's local store. Silo does not need them to serve slim picks, context,
  or aggregates.
- **No AI in the broker.** Ranking stays deterministic; Jev or other model work
  stays in the app/companion that owns it.
- **No interest editing in Silo.** Times Up stays the interest editor and lane
  scorer; Silo stores the current bounded snapshot and compact feedback.
- **No read states, subscriptions, boards, or highlights.** Those remain in
  their owning apps, per `apps/silo/api/AGENTS.md`.
- **No raw analytics or event history.** Coarse opt-in aggregates only.
- **No compatibility shims.** Breaking shape changes update consumers and
  `X-Api-Version` together, per the root API versioning rule.
