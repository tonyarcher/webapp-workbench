# O. Speed, offline, and trust

Part of the [Eightball moonshot](../MOONSHOT.md).

Times Up's platform theme started from a working reader and asked how it
survived planes, flaky instances, and its own growth. This app starts from
a working scroller with an IndexedDB cache (ten-minute TTL), a stamped
service worker, and online-only writes. The fediverse makes every platform
assumption worse: instances go down for days, a reader's server is someone
else's hobby box, and "offline" is a Tuesday. This theme is the bet that
the client stays honest and fast under those conditions — caches that say
when they are stale, offline that means reading what you saved rather than
a spinner, and performance budgets that fail CI before they fail readers.

## O1. Offline read pack

- **Why.** A reader on a plane with a Lemmy instance's hobby server between
  them and anywhere is the fediverse norm, not an edge case. Today offline
  gets an error state and whatever the ten-minute cache happens to hold.
- **What.** An explicit offline pack: the reader pins lanes, boards, and
  saved items for offline retention, and the app materializes them —
  bodies, thread contexts, and media at a reader-chosen size cap — into
  IndexedDB under a visible storage budget with per-lane usage shown.
  Offline, pinned lanes scroll from the pack with pack badges and fetch
  times; unpinned lanes show their last cached state labelled as such
  instead of an error page. Pack refresh happens on reconnect with a diff
  count ("12 new since you pinned"), never silently. Eviction is
  reader-controlled and LRU within the budget, and the pack never exceeds
  the budget to finish a download.
- **Half.** `client` and `db`.
- **Effort.** `L`.
- **First test.** Pack materialization fixtures fill a lane to its budget
  exactly, offline scroll renders pinned items with badges, and an
  over-budget pack request stops at the cap with the remainder named.

## O2. Cache architecture, second edition

- **Why.** The app's own rule — every cache key includes every closed-over
  parameter: instance, feed type, sort, NSFW filter, software version — is
  written in this app's AGENTS.md because omitting one has already produced
  stale-provider bugs. Multi-account, multi-software caching multiplies
  the parameters and the ways to forget one.
- **What.** The rule becomes a codified key builder: every query key is
  built by named factories (the `*Key` suffix convention the repo already
  uses) taking a params object whose fields include account, instance,
  software, lane, sort, filter, cursor generation, and schema version.
  TTLs become per-data-kind policy — site and capabilities long, timelines
  short, notifications shortest, rules and follows medium — each with a
  stale-while-revalidate honesty badge where stale data is shown. Writes
  follow the established order: database first, then cache patch or
  invalidation, with the A4 dedupe copies invalidated together so one
  server's fresh count never renders beside another's stale one.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Key-builder unit tests: changing any single parameter
  changes the key, no factory accepts a partial params object in type
  tests, and TTL policy fixtures pin each data kind's lifetime.

## O3. Performance budgets in CI

- **Why.** Scroll jank and bundle bloat are regressions that unit tests
  cannot feel. The shared component serves three apps in this repo, so one
  consumer's media change can tax every scroller silently.
- **What.** Budgets enforced where this repo already enforces its floors:
  a bundle-size budget for the app shell, scroll-frame budgets measured
  against D5's deterministic fixtures (no blank slide during a fast flick
  at throttled fetch), and long-task limits during media-heavy lane scrolls
  in the component test harness. Budgets live next to the gates that
  already exist — the coverage floors in the workspace configs — with local
  overrides documented where a CI runner's noise needs headroom. A budget
  failure names the regressed surface, not just a number.
- **Half.** `client` and `shared`.
- **Effort.** `M`.
- **First test.** Budget checks run green on the current tree with headroom
  recorded, and a planted fixture regression (forced blank slides) fails
  the budget step with the surface named.

## O4. Background refresh without a resident process

- **Why.** Badges and digests that only update while a tab stares at them
  are a lie of omission. Browsers offer periodic background sync and push
  with wildly different support, and a PWA that promises more than the
  platform gives will be caught out by its own copy.
- **What.** Where the platform supports it, the service worker performs
  periodic, budget-bounded refreshes: unread counts per account for the
  badge (H4), head-of-lane checks for pinned lanes, and outbox retries
  (F5) — each registered only with the reader's permission for that job,
  each stopping on first failure with backoff, none holding the device
  awake for scroll-grade fetching. Where the platform does not support
  periodic sync, refresh happens at launch and on reconnect, and the
  settings surface says which model the current browser gets, in plain
  words. Background work is owned by the service worker's lifecycle with
  generation checks after every await, per the repo's async-lifetime rules:
  a job started for a removed account writes nothing.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Service-worker job fixtures: a removed account's queued
  job writes nothing, badge counts after a background refresh match H3's
  aggregate, and unsupported-platform browsers render the launch-refresh
  explanation.

## O5. Multi-tab and account-switch race safety

- **Why.** Two tabs scrolling two accounts, or a switch mid-fetch, are the
  classic fediverse-client corruption stories: a write lands on the wrong
  account, a cache invalidates the tab you are reading, a draft belongs to
  whoever opened the composer last. The repo's async rules already name
  the pattern — recheck the owner after every await — this theme applies
  it to the account dimension.
- **What.** Account-scoped operations carry their account identity through
  every await and re-verify it before writing: composer sends, outbox
  retries, cache patches, and lane-anchor saves all assert the account is
  still the intended one and the surface still connected, aborting cleanly
  with the draft preserved when they are not. Cross-tab coordination uses
  a broadcast channel for cache invalidation and account-removal events so
  a removal in one tab stops another tab's queued writes. Settings
  read-modify-write stays in its single transaction, now exercised by a
  two-tab fixture. Ambient loops (pollers from H4 and O4) belong to the
  shell that started them and die with it.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Race fixtures: switch account mid-send and assert the
  write aborts with its draft intact, remove an account in one tab and
  assert the other tab's queued job writes nothing, and concurrent
  settings saves lose no patch.

## O6. Virtual-list deflake, as a permanent fixture suite

- **Why.** This repo has already spent a branch deflaking the virtual list
  behind this app's scroll feed. The failure class — variable-height
  items, instant account switches, media arriving late — will outlive
  everyone who remembers the fix, unless the fixtures that reproduce it
  are permanent.
- **What.** The stress fixtures from D5 become a named, permanent suite in
  the shared component and this app: ballooning text items, late-arriving
  media that changes slide height twice, account switches mid-scroll,
  lane switches mid-fetch, and resize during an active snap. Each fixture
  is deterministic (seeded timings, mock fetch) and asserts the reader's
  invariants — active item stable, no blank slide, no duplicated item —
  rather than implementation details. The suite runs in the existing
  component and DOM test entry points so it cannot be skipped quietly. D5 owns the tuning decisions these
  fixtures measure.
- **Half.** `shared` and `client`.
- **Effort.** `M`.
- **First test.** The suite reproduces each historical flake class when its
  guard is deliberately broken in a fixture branch, and passes clean on
  the current tree in CI time comparable to the existing suites.
