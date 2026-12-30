# Fediverse moonshot: one thumb, every server

A working wishlist for the vertical-scroll reader in
`apps/eightball`. Each item is a work order: promote it to a
GitHub issue, build it, and mark it shipped here. The doc is split into
one file per theme under `moonshot/` so each theme stays readable,
reviewable, and independently promotable. Open work is tracked in labels
`eightball` and `moonshot`; this index is the map, the theme
files are the territory.

The product name is Eightball: flick the scroll and shake out the next
answer the fediverse has for you. Unlike the toy, this Eightball never
guesses and never answers "reply hazy": every item names its server, its
software, and why it surfaced, and the scroll stops when your budget says
stop. Code, routes, packages, and issues use
the `eightball` slug. One deliberate exception: the IndexedDB database
name keeps its pre-rename value so existing installs retain their
settings and sessions across the rename (see the note in
`src/db/schema.ts`).

This moonshot follows the shape Times Up's moonshot took at its largest —
twenty themes, lettered containers, numbered slices, each slice stated as
Why, What, Half, Effort, and First test — and aims it at a different job.
Times Up is a news desk. This app is a fediverse client with a vertical
scroll at its center, and the moonshot is what happens when "we still want
that part" — the scroll — stops being a Lemmy-only reader and becomes a
full Lemmy and Mastodon client: unified lanes across accounts and software,
real participating, real people, honest translations where the software
families disagree.

How to read an item: **Why** is the user value, **What** is the shape of
the change (never a line-by-line spec; the issue carries that), **Half**
says where the code goes (`client` for this app, `shared` for the
`apps/vertical-scroll-component` package, `db` when IndexedDB is part of
the slice), **Effort** is a rough size (`S` under a day, `M` two to four
days, `L` one to two weeks, `XL` three weeks or more), and **First test**
names where the assertions land, in this repo's existing styles: provider
and db smoke scripts under `scripts/`, DOM tests under `test/`, the axe
audits in `e2e/accessibility.spec.ts`, and the shared component's suites.

## Theme map

| Theme                                    | File                                                                 | The job in one line                                                                                                         |
| ---------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| A. One stream, every server              | [moonshot/a-inbox.md](moonshot/a-inbox.md)                           | Lanes that span accounts, instances, and software, merged with dedupe, resume, and grounded enrichment blocks.              |
| B. Mastodon compatibility                | [moonshot/b-mastodon.md](moonshot/b-mastodon.md)                     | Probing, a read provider, OAuth login, rich statuses, notifications, and compatible-server honesty.                         |
| C. Lemmy and PieFed depth                | [moonshot/c-lemmy-piefed-depth.md](moonshot/c-lemmy-piefed-depth.md) | Comment trees, write actions, moderator surfaces, instance rules, and API-generation watch.                                 |
| D. Scroll craft                          | [moonshot/d-scroll-craft.md](moonshot/d-scroll-craft.md)             | Gestures, media sessions, keyboard parity, restoration, preload, and in-scroll peeks.                                       |
| E. Read better                           | [moonshot/e-read-better.md](moonshot/e-read-better.md)               | One detail view, safe long-text rendering, media detail, link cards, reading preferences, context jumps.                    |
| F. Participate                           | [moonshot/f-participate.md](moonshot/f-participate.md)               | Compose, reply, react and amplify, an outbox that loses nothing, and confirmations that fit the risk.                       |
| G. People and communities                | [moonshot/g-people-communities.md](moonshot/g-people-communities.md) | Profiles, groups, follows management, lists as lanes, people discovery, one moderation drawer.                              |
| H. Notifications and inbox               | [moonshot/h-notifications.md](moonshot/h-notifications.md)           | A merged, filterable, truthfully-read inbox across uneven software surfaces, plus digest editions.                          |
| I. Search and retrieval                  | [moonshot/i-search.md](moonshot/i-search.md)                         | Global search, resolve-anything, hashtags and trending, operator syntax, saved searches, local archive search.              |
| J. Triage and calm                       | [moonshot/j-triage.md](moonshot/j-triage.md)                         | Mutes with test drives, structural filters, fuzzy clusters, quotas, snooze and hide, focus sessions, sensitive handling v2. |
| K. Organize and own your data            | [moonshot/k-organize.md](moonshot/k-organize.md)                     | One saved folder, local boards, follow import, credential-free export, account switching, settings by file.                 |
| L. Discovery                             | [moonshot/l-discovery.md](moonshot/l-discovery.md)                   | A software-aware instance picker, provenance-labelled registries, starter packs, seeds, trending, health signals.           |
| M. Media engine                          | [moonshot/m-media.md](moonshot/m-media.md)                           | One media model, image and video pipelines, audio items, uploads with alt text, polls.                                      |
| N. Safety, privacy, and protocol hygiene | [moonshot/n-safety.md](moonshot/n-safety.md)                         | Sanitizer policy, token custody, trust signals without judgements, probe discipline, reports, accessibility.                |
| O. Speed, offline, and trust             | [moonshot/o-speed-offline.md](moonshot/o-speed-offline.md)           | Offline read packs, codified cache keys, CI budgets, background refresh, race safety, deflake fixtures.                     |
| P. Ambient assistance                    | [moonshot/p-ambient.md](moonshot/p-ambient.md)                       | Why-this-item reasons, gated ranking, coverage balance, triage batches, editorial processing profiles.                      |
| Q. Pro treatment                         | [moonshot/q-pro.md](moonshot/q-pro.md)                               | Command palette, a complete keyboard map, moderator workbench, bulk actions, deep links and share intents.                  |
| R. Browser-native surface                | [moonshot/r-browser-native.md](moonshot/r-browser-native.md)         | Instance-first onboarding, permission order, badge and notification routing, outbox sync, a truthful limits page.           |
| S. Cross-software semantics              | [moonshot/s-semantics.md](moonshot/s-semantics.md)                   | A lossless canonical model, capability matrix, visibility, identity, multilingual output, and optional relay custody.       |
| T. Documentation, help, and dogfood      | [moonshot/t-docs-dogfood.md](moonshot/t-docs-dogfood.md)             | Per-surface help, onboarding docs, a pinned fixture library, release notes, and moonshot maintenance.                       |

## The vision: a day in the life

You open the app at breakfast with two accounts signed in — one Lemmy
account for communities, one Mastodon account for people — and the home
lane is already there, merged, resumed exactly where the thumb left it
last night with a small pill counting what arrived above. The first screen
is a post from a community on sopuli.xyz, reshared an hour ago into your
main instance; the dedupe chip says so, and the counts under it are the
copies' own numbers, labelled per instance. You flick. A boosted status
from someone you follow, unwrapped to its author with the booster named. A
video from a programming community, muted by policy, auto-advancing is off
for mixed lanes. Three flicks in you press-and-hold the item menu and save
two things without leaving the scroll.

The transit strike thread is everywhere this morning, so the mute you set
last week — test-driven before you saved it, mirrored to your Mastodon
server, client-only on Lemmy and labelled as such — is doing its quiet
work. A mention notification arrived overnight; the badge says two, one
per account, and the inbox shows the mention first with its thread context
ready and the reply composer armed for the right parent when you tap it.
You answer in twenty seconds, the outbox confirms the send, and the
marker moves because you demonstrably arrived, not because the item
scrolled past.

Midday is a hashtag lane. You paste a profile URL from another client into
the resolve bar, and the app opens that person — resolved through your
Lemmy server, canonical address in the header, follow offered through the
account that can actually follow them. You build next month's reading
board from three servers' posts in one sitting, board entries carrying
notes, because next month's board is local data that no instance outage
can take from you.

Evening is the digest edition: mentions, replies, grouped boosts with
counts intact, follow requests — a bounded queue with a timer and a done
screen that says five read, two skipped, nine left for tomorrow's resume
anchor. You stop when the queue ends, which is the point. The app never
asked for streaks, never darkened a badge it had not earned from a server
marker, and never once showed a downvote button on a Mastodon status,
because in this client the software's verbs are the software's, translated
honestly or not at all.

That is the product: not a firehose with a nicer gesture, but a desk with
a scroll on it — every server you live on, one thumb, and nothing in the
stream you cannot explain, pause, filter, export, or leave.

## Scroll psychology: outside-in attention design

The vertical scroll is not a list that got taller. It changes what the
reader is doing, and the design rules follow from the change.

- **One decision per screen.** Each item is a full-bleed commit: read this,
  react to this, leave this. The card's job in its first glance is to make
  that decision cheap — author, community or account, media, and honest
  counts visible before the flick, not after a tap. A screen that
  requires opening to be understood has failed as a screen.
- **The meta line is the scent.** Community, author address, age, and
  counts tell the reader what kind of thing this is and whose room they
  are standing in. In a merged lane that scent must include the machine
  readable truth the single-server app could imply: home instance,
  software, and executing account for every action. Implied provenance is
  provenance lost.
- **Gestures are grammar, not shortcuts.** A flick that advances, a
  long-press that opens the verb menu, a double-tap that likes — a small,
  stable grammar the thumb learns once and applies everywhere, with every
  verb also reachable by button and key (theme D). Novel gestures per
  surface would tax the reader on every lane change; sameness is the
  feature.
- **Media carries the dwell.** Text items are read at thumb speed; media
  items are dwelled on. Autoplay and sound policy (D2) is therefore an
  attention policy, not a player setting: the app earns pauses by showing
  the right media muted and legible, and spends trust every time it makes
  noise or burns data unasked.
- **The scroll must be stoppable.** Infinite scroll without an end is a
  slot machine with better typography. Budgets (A6), focus sessions (J5),
  digest editions (H6), and a done screen with "left" counts are the
  counter-design: the scroll goes on as long as the reader wants, and
  stopping is a first-class, satisfying state — not an interruption.
- **Dedupe is honesty, not tidiness.** Showing the same post three times
  because three servers delivered it teaches readers the network is
  broken. Collapsing it with its copies labelled (A4) teaches them how
  federation actually looks, which is the app's one educational duty.
- **Calm beats engagement.** No streaks, no manufactured urgency, badges
  only from server truth (H3). The reader who trusts the badge reads the
  mentions; the reader who has been lied to disables notifications and
  the whole inbox theme dies. Outside-in attention design trusts the
  reader's stated intent — lanes, budgets, mutes — over inferred hooks.

## Where we stand

Read from the code, not from memory. What already beats the default
two-tab fediverse routine:

- A vanilla-DOM vertical scroll driven by the shared
  `apps/vertical-scroll-component` package (slides, embeds, media
  sessions), consumed by this app's scroll feed over infinite queries —
  flick-by-flick media reading today, on Lemmy and PieFed.
- Two real providers behind one domain model: Lemmy in
  `src/services/lemmy.ts`, PieFed in `src/services/piefed.ts`, with
  per-software sort subsets, site probing that distinguishes the two, and
  a 404 hint that names the likely cause.
- Multi-server with per-instance sessions: saved servers, a popular-servers
  picker merging a bundled list with a live Lemmy registry (24-hour cache),
  Lemmy password login storing a per-instance JWT, and account-scoped
  settings in IndexedDB through `src/db/`.
- List mode beside scroll mode, community search with debounce, the full
  Lemmy sort set as declared in the types (Scaled included, offered
  through the sort picker the app builds from that list), an NSFW
  Include/Exclude/Only filter, and posts plus communities cached in
  IndexedDB under a ten-minute TTL (`CACHE_TTL_MS` in `src/types.ts`,
  applied by the hydrate layer) behind TanStack Query infinite lists
  carrying thirty-second in-memory stale times and a virtual list.
- The safety seeds: every derived href and src through `safeUrl`, strict
  provider mappers rejecting unexpected shapes, 15-second request
  timeouts, DB-first cache updates, settings read-modify-write inside one
  transaction, and cache keys that include every closed-over parameter.
- A stamped-service-worker PWA served from a subpath, an accessibility e2e
  audit against the real theme, and coverage-gated DOM tests in real
  Chromium.

Honest gaps, which the themes above exist to close:

- Read-only past login: no voting, saving, subscribing, commenting,
  composing, blocking, or reporting anywhere in the app.
- No Mastodon at all: no provider, no OAuth, no statuses, notifications,
  polls, or accounts — the entire second software family is absent.
- No object depth: no post detail, no comment threads, no profiles; a post
  card's comment count is a number with nowhere to go.
- One active instance at a time, and switching wipes feed state and
  caches; routes name numeric community ids on the current instance only.
- Search means community names on one server. No post search, no people
  search, no resolving pasted handles or URLs into objects.
- No notifications surface of any kind, no read markers, no badge beyond
  what a tab happens to hold open.
- Media is render-what-the-post-carries: no unified media model, no audio
  items, no upload path, alt text only where a thumbnail happens to carry
  it, polls nowhere (they do not exist on Lemmy; they are simply absent
  on the Mastodon side we do not have).
- No offline story beyond a ten-minute cache, no outbox, no drafts —
  typed text survives nothing but the composer it was typed in.

## Conventions for every item

Times Up's moonshot opened with conventions so each slice could be
promoted cold. These are the same service, adapted to a client that talks
to other people's servers:

- **Providers at the seam.** Each software gets a provider beside the
  existing Lemmy and PieFed services, mapping wire shapes into the shared
  model (theme S1) and reporting capabilities (S2). Features consume
  providers; features never call instance URLs directly, and no UI
  branches on a software name instead of a capability.
- **The canonical model is lossless.** Unification preserves
  software-specific fields in the extras bag and renders the differences
  (visibility, votes versus favourites) instead of flattening them.
  A field on the wire with no model home fails a completeness test until
  it is classified (S1).
- **Cache keys carry everything.** Every query key is built by a named
  `*Key` factory over a full params object — account, instance, software,
  lane, sort, filter, schema version — per this app's existing rule.
  Writes go to the database first, then the cache patches or invalidates;
  settings read-modify-write stays inside one transaction.
- **No raw IndexedDB in components.** Persistence goes through `src/db/`;
  components hold no shared state in their own fields.
- **Untrusted input stays untrusted.** Every href and src from instance,
  post, or account data passes `safeUrl()`; HTML and markdown bodies
  render only through the E2/N1 sanitizer with hostile fixtures as the
  contract. Tokens are never logged, exported, or sent to a host that did
  not issue them (N2).
- **Vanilla stays vanilla.** No Lit in this app; components are vanilla
  DOM on the existing base element, shared scroll behaviour belongs in
  `apps/vertical-scroll-component`, and fediverse screens stay local to
  this app. After editing the shared component, rebuild it before this
  app picks the change up.
- **Probing is credential-free.** Instance discovery sends no tokens,
  requires TLS except loopback, caps response sizes, and reports CORS and
  dead-host failures as distinct named states (N4).
- **Tests land with the slice.** Service, db, and query changes extend the
  matching `scripts/*-smoke.ts`; UI changes extend the DOM suites under
  `test/`; media and scroll changes extend the shared component's suites;
  accessibility-affecting changes extend the axe e2e. The workspace gate
  is test then build in `apps/eightball`, then
  `bun scripts/verify.mjs --module=apps/eightball` from the
  repo root, then a Chrome pass on the deployed app for anything the
  reader can see.
- **Decision model discipline.** Where theme P uses the repo's decision
  model, it follows the house rules: batched typed questions, thresholds
  in code, quotas respected, keys server-side only, deterministic local
  fallback always. No model writes prose in this app. No key ever ships
  to the browser.
- **No required server.** This moonshot is a client first: it works fully
  direct-to-instance with no first-party backend. A companion API may bolt
  on loosely (S7) behind capability detection — features degrade to local
  behavior when it is absent, and it never holds instance credentials
  except for the explicitly delegated accounts of the opt-in server-side
  feed relay in S9. A slice that needs one earns the decision in sequencing
  rather than smuggling infrastructure into a feature.

## Sources, opinions, and optional analysis

A moonshot that hides its homework becomes indistinguishable from
marketing. This one runs on three fuels, kept separate so each can be
argued with on its own terms.

### External sourcing

Claims about other people's software come from their published surfaces,
read at the provider seam and pinned in fixtures (T3) rather than
remembered:

- **Mastodon API documentation** (docs.joinmastodon.org) for timelines,
  statuses, accounts, notifications, markers, push subscriptions, polls,
  and the OAuth application flow in theme B. Where the documentation and
  a live instance disagree, the instance wins for that instance and the
  disagreement becomes a B7 capability fixture.
- **Lemmy's API and source** (join-lemmy.org, the Lemmy repository) for
  post and comment writes, media upload, and the v3-to-v4 evolution in
  C6. **PieFed's alpha API** as actually served by PieFed instances, not
  as its Lemmy-shaped cousin promises — C3's per-action probes are the
  sourcing, and drift becomes fixtures.
- **NodeInfo** schemas for software and version discovery in B1, and the
  **ActivityPub** recommendation for what a canonical id is and is not
  (S4). These are the only protocol documents this moonshot treats as
  normative; everything else is an implementation's behaviour, cited as
  such.
- **Instance directories**, with the honesty L2 already demands: this
  repo already consumes the awesome-lemmy-instances CSV from
  `src/services/registry.ts`, bundled list under it. Mastodon directories
  that need an API key are not a keyless live source, and L2 says so
  instead of laundering a bundled snapshot into a live claim.
- **This repo's own prior art**, sourced from code and issues rather than
  vibes: Times Up's moonshot structure and conventions, its
  read-first-then-write and confirmable-action patterns (F6), the
  user-api fediverse sign-in decision recorded in issue #218 (identity
  keyed on host plus remote account id, no fediverse tokens stored —
  imported into S4 and N2 as house law), and this app's shipped seams in
  `src/services/lemmy.ts`, `src/services/piefed.ts`, `src/db/`, and the
  shared scroll component.

No external benchmark, review, or user study is cited anywhere in these
files, because none was done. Where a claim would need one — "readers
prefer bounded digests" — it is filed under opinions below.

### Opinions held

These are positions, not findings. They are stated so a future reader can
disagree efficiently instead of reverse-engineering them from fifty
slices:

- The scroll is the product; detail views, inbox, and search exist to
  serve returns to it, not to replace it with a conventional client.
- A bounded session that ends well (A6, J5, H6) beats an infinite feed
  that never asks you to leave. Stopping is a feature with a done screen.
- Badges and counts must be server truth or labelled local state (H3).
  A client caught inflating its own numbers loses the reader permanently.
- Lemmy and Mastodon are both first-class or the unified lane is a lie;
  PieFed is a real third provider whose gaps are probed, not papered
  over.
- Translating honestly (S3, S4) beats translating smoothly. "These two
  things are not the same" is a UI sentence this app will say often.
- Local-first organization (boards, saved searches, mutes with mirrors
  labelled) beats server-side settings the reader cannot export. The
  reader's structure is the reader's property (theme K).
- No required server. The client is complete on its own; a companion API
  may bolt on loosely (S7) for sync and scoring, with S9's opt-in delegated
  feed relay as the sole credential-custody exception, earned in sequencing
  rather than smuggled into a feature.

### Optional analysis, bounded

Analysis in this app is optional by construction, in two grades only:

- **Deterministic, on-device, always available.** Why-this-item reasons
  from provable local facts (P1), coverage balance over the reader's own
  fetched items (P3), fuzzy duplicate clustering with stated reasons
  (J3), and the deterministic queue floor (mentions, then followed
  authors, then recency). This grade ships in Phase 1 regardless of any
  model.
- **Decision-model, opt-in by deployment.** Jev-ranked catch-up ordering
  (P2) and duplicate judgement assistance (P4) exist only where a
  server-side decision path is deliberately configured under the house
  rules in the conventions above — batched typed questions, thresholds in
  code, no browser keys, no generated prose — and fall back to the
  deterministic grade silently in behaviour but loudly in labelling: the
  queue header says which mode built it.

Everything beyond those two grades is a non-goal above: no free-form
summaries, no AI-composed replies, no engagement ranking of the whole
feed. If a future moonshot wants a third grade, it argues for it as its
own item, with its sourcing and its exit criteria attached.

## Sequencing

Six phases, each shippable, each leaving the app better than it found it.
Within a phase, slices are mostly independent; across phases, the
dependencies are real.

- **Phase 0 — Foundations.** S1 (canonical model), S2 (capability
  matrix), B1 (probing), O2 (cache keys v2), D5/O6 (deflake fixtures).
  Nothing reader-visible except fewer surprises, and everything after
  stands on this. The Lemmy and PieFed adapters migrate first and prove
  the model against existing fixtures before Mastodon touches it.
- **Phase 1 — Mastodon reads.** B2 through B7, M1–M3 media mapping,
  E1/E2 detail and rendering, A1/A2 unified lanes behind the lanes the
  reader already has. End state: scroll Mastodon beside Lemmy, read both
  properly, still read-only.
- **Phase 2 — Participate.** C1–C3 threads and writes, F1–F6 compose,
  reply, react, outbox, confirmations, M5 uploads, M6 polls. End state:
  the login button finally does something, on both softwares, with no
  typed text losable.
- **Phase 3 — People and inbox.** G1–G6, H1–H6, I1–I5 search. End state:
  profiles, follows, lists, a truthful inbox, and finding anything. I6's
  local archive lands here too, riding the caches Phase 0 disciplined.
- **Phase 4 — Calm and craft.** J1–J6 triage, D1–D4 and D6 scroll craft,
  E3–E6 reading depth, K1–K6 organization, L1–L6 discovery, Q1–Q5 pro
  surfaces. End state: the merged firehose is livable, the thumb grammar
  is complete, and leaving the app with your data is boring — the highest
  compliment portability gets.
- **Phase 5 — Optional depth.** P1–P5 assistance (P1's extractive reasons
  can land in Phase 1 beside the lanes), O1/O3/O4/O5 platform hardening,
  R1–R5 browser surface, N3/N5 trust and report polish, T1–T5 docs and
  dogfood continuous from Phase 0. Anything here can slip a phase without
  breaking the ones before it, which is how you know the sequencing is
  honest.

Two sequencing rules worth stating. First, write actions (Phase 2) never
precede the outbox and confirmation slices (F5, F6) inside their phase: a
client that can post but cannot protect a draft is worse than read-only.
Second, unified lanes (Phase 1) ship behind per-server lanes that keep
working — merging is additive forever, so a bad merger week is a setting
away from the app readers already trust.

## Non-goals

What this moonshot deliberately will not copy from other clients, stated
once so no slice re-litigates it:

- **No required server, no federation hosting.** The app does not host
  ActivityPub actors, run an ActivityPub relay, or federate on the reader's
  behalf. Identity lives on the reader's instances; the client visits, it
  does not reside. An optional companion API (S7) is a bolt-on for sync and
  scoring only — never required, and never a credential holder except for
  the explicitly delegated accounts of the opt-in server-side feed relay in
  S9 (encrypted in `eightball-api`'s own database, deleted on revocation).
- **No identity merging by resemblance.** Same username on two hosts stays
  two accounts unless an ActivityPub id proves otherwise (S4). No social
  graph stitching, no "this is probably you" suggestions.
- **No engagement mechanics.** No streaks, no autoplay-sound surprises, no
  manufactured urgency badges. The scroll stops when the reader stops
  (A6, H6); a bounded session ending is a success state.
- **No generated prose.** No AI-written summaries, replies, or digest
  text. The decision model, where used at all (theme P), selects and
  scores existing items with receipts; the reader's words stay the
  reader's.
- **No token tourism.** Mastodon tokens never authenticate to Lemmy, the
  workbench identity sign-in (user-api) is a separate door this client
  does not need, and no exportable file in theme K carries a credential.
- **No algorithmic feed sovereignty.** Ranking help (P2) orders a bounded
  queue the reader requested, with the floor order always available.
  There is no opaque "For You" replacement for the follow graph, and the
  follow graph itself is the reader's to manage (G3).
- **No encrypted-messaging promises.** Mastodon direct visibility is not
  end-to-end encryption and the app never implies otherwise (S3). Private
  means private to the servers that carry it, full stop.
- **No third-family client in v1.** Bluesky/AT Protocol and Misskey-family
  APIs are detected and answered honestly (B7), not adopted. A future
  moonshot theme can promote them deliberately; this one will not absorb
  them accidentally.
- **No engagement analytics.** No telemetry pipeline, no reading-history
  upload, no cross-instance tracking. The coverage meter (P3) reads the
  reader's own fetched items on-device, or it does not run.

## Documentation map

- `MOONSHOT.md` — this index: vision, psychology, current state,
  conventions, sequencing, non-goals.
- `moonshot/a-inbox.md` through `moonshot/t-docs-dogfood.md` — the
  twenty themes, A1 through T5, one file each.
- `AGENTS.md` in this directory — the enforceable rules for this app
  today; moonshot items that change a rule change this file in the same
  slice, never instead of the code.
- GitHub issues labelled `eightball` and `moonshot` —
  promoted slices as work orders, grouped under letter containers by
  theme, each linking back to its item here.

Start an issue by number or say "work on the next fediverse issue."
