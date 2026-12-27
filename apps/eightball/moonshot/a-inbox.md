# A. One stream, every server

Part of the [Eightball moonshot](../MOONSHOT.md).

Today the app is one server at a time. Settings hold a single active instance,
and switching instances drops every feed query and wipes the post and community
caches. That is the right shape for a reader of one Lemmy server. It is the
wrong shape for a fediverse client, where the interesting feed is the union of
the places the reader lives. This theme keeps the vertical scroll and widens
what a lane can contain: a lane is a saved, named set of sources spanning
accounts, instances, and software, merged into one scroll stream. Unified
never means blended into mush. Every item keeps its home instance, its
software, and its original author address visible, and every per-server lane
keeps working exactly as it does today.

## A1. Unified home timeline

- **Why.** Switching servers to see the other half of your day destroys scroll
  position, caches, and momentum. A fediverse reader who posts on Lemmy and
  reads on Mastodon should open one app and scroll one home.
- **What.** A lane is an ordered set of sources. A source is one feed on one
  server under one account: Lemmy Subscribed or All, PieFed equivalents, a
  Mastodon home timeline, a Mastodon list. The home lane defaults to every
  connected account's home-equivalent source. Per-source pages merge by
  published time, newest first, with a stable tie-break on canonical id so
  items never swap places between fetches. Each source pages independently
  (Lemmy page numbers, Mastodon max_id cursors) and exhausts independently;
  the merger asks only for the pages it needs to fill the visible window plus
  look-ahead, never fetch-everything-then-sort. A source that fails keeps its
  last good position and shows its own error slot; it never takes the lane
  down with it. Repeated 429 or Retry-After responses open a per-source
  circuit breaker: honoured backoff, the lane slot shows the breaker state
  and next retry time, and other sources keep streaming.
- **Half.** `client` and `db`. Lane definitions and per-source cursors persist
  in IndexedDB. The shared scroll component consumes one merged item stream
  and does not change its contract.
- **Effort.** `L`.
- **First test.** A pure merger smoke test: fixture pages from three sources
  interleave in time order, a duplicate timestamp keeps a stable order, one
  source exhausting and one source failing leave the other two untouched, and
  the merger requests no more than the pages the window needs.

## A2. Per-software lanes, honestly labelled

- **Why.** "All" does not mean the same thing on every server. Lemmy All is
  everything the instance federates; a Mastodon federated timeline is one
  instance's view of the network; a Mastodon home timeline is only accounts
  you follow. Labelling them as the same word teaches the wrong mental model.
- **What.** Every source keeps a human label built from software, instance,
  account, and feed kind: "lemmy.ml — Subscribed — @you", "mastodon.social —
  Home — @you@fosstodon.org". Lane headers keep per-server lanes one tap away
  next to the unified lane. The feed-type mapping is written down once, in
  app, as a small table: Home, Local, Federated, and Subscribed equivalents
  per software, with the gaps named (Lemmy has no follow-graph home timeline
  distinct from Subscribed; Mastodon public timelines are per-instance
  views). Items in the merged stream carry a compact provenance chip so a
  post from a second server never reads as a local post.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** DOM tests for the lane picker render each source label from
  its parts, and a mapping-table unit test covers every software and feed
  kind, including the ones with no equivalent.

## A3. Lane builder and lane filters

- **Why.** "Everything from everywhere" is a starting point, not a daily
  driver. Readers want "communities plus my Mastodon lists, no video, this
  language only" and they want it saved, not rebuilt every visit.
- **What.** Lanes become editable objects: name, sources, and filters for
  account, software, instance host, NSFW state, and
  hashtag or community. Lanes persist, reorder, pin to the header, and retire
  without deleting their sources. Filters run client-side over the merged
  stream with counts shown before applying, so "12 items, 3 from the server
  you excluded" is visible instead of discovered by scrolling. A lane with
  zero sources is a valid empty state with a builder shortcut, never an error.
  Media-kind, language, body-length, and quality predicates are J2's,
  layered on the lane: A3 selects sources, J2 selects shapes.
  screen.
- **Half.** `client` and `db`.
- **Effort.** `L`.
- **First test.** A lane-filter smoke test over merged fixtures: each filter
  dimension narrows independently, excluded-source counts are exact, and a
  saved lane round-trips through IndexedDB with every field intact.

## A4. Cross-instance deduplication

- **Why.** The same post reaches a reader through several servers: followed
  on the author's instance, reshared into a home instance, and local to a
  community's server. Three stream slots, one object, three different score
  counters that each look authoritative.
- **What.** Dedupe on canonical identity only: ActivityPub id first, then
  canonical URL, then software plus remote id. Title similarity is not
  identity and belongs to the fuzzy clustering in theme J. Collapsed copies
  render one item with an "also on" chip naming the other instances; expanding
  it shows each copy with its own stats and its own open-original link. Counts
  are per-instance views and are never summed, averaged, or hidden behind a
  single number. Actions target the copy the reader is looking at, and the
  chip says which server an action will hit before it is taken.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Merger fixtures where the same ActivityPub id arrives from
  two sources at different ages collapse to one slot with two copies, stats
  stay per-copy, and two different posts that merely share a title do not
  collapse.

## A5. Resume position per lane

- **Why.** The single-instance app already loses its place when you switch
  servers. In a unified lane, leaving for a notification and coming back to
  "somewhere near the top, probably" would make the merged lane unusable.
- **What.** Each lane persists an anchor: canonical item id, per-source
  cursors, and the last visible item at exit. Returning restores the anchor
  exactly, with a "N newer above" pill that jumps to the lane head without
  losing the anchor. Scrolling past an item is not reading it; seen-position
  and read-state stay separate concepts, and theme H owns read markers.
  Anchors are per lane and per account set, so switching accounts never
  resumes into another account's position. Eviction is explicit: clearing a
  lane's cache clears its anchor and says so.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** A db smoke test round-trips anchors per lane, and a DOM test
  restores a mid-lane position after the lane's items re-render, including
  after one source has gained newer items above the anchor.

## A6. Catch-up budget: five minutes worth

- **Why.** A unified inbox is bigger than any single server feed was. Without
  an end, the scroll becomes the day. Times Up learned this with reading
  budgets; the fediverse needs the same defence.
- **What.** A catch-up action builds a bounded queue from the lane head:
  pick 2, 5, or 15 minutes, or a fixed item count. Items carry reading-time
  estimates from text length and media kind, shown on the queue screen. The
  session ends at the budget with a done screen: items read, items skipped,
  items left, and a one-tap snooze-the-rest that parks the queue head as the
  resume anchor. Notifications the reader chose to include (mentions first)
  can join the queue ahead of timeline items, labelled as such. Nothing is
  marked read by being queued. This slice is the bounded-queue engine and
  done-screen contract; H6's digests and J5's focus sessions are producers
  and workouts that feed it, not separate queue runners.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Queue-builder unit tests: estimated times sum inside the
  budget on text, image, and video fixtures; skipping an item frees its
  budget; the done-screen projection counts read, skipped, and left exactly.

## A7. Grounded enrichment blocks and history context

- **Why.** Horizon does not stop at scoring: selected items get explicit output
  blocks (summary, background, past coverage, community discussion) grounded in
  supplied content and declared tools, with citations when a web tool is used.
  Sloup's verse already proves the built-in browser LLM can write from the
  first loaded feeds, and Silo already supplies past-coverage context, but the
  two are not yet a structured, inspectable enrichment step.
- **What.** Each profile declares non-overlapping section blocks with a prompt
  and an explicit tool list (`history_search` over local/Silo data, optional
  `web_search`). Only declared tools may run for a block; the renderer groups
  localized or styled blocks without a final free-form model call. Every claim
  traces to the supplied dispatches or a cited tool result; if no built-in
  model is ready, enrichment degrades to the existing condensed dispatch and
  provenance chips rather than inventing background.
- **Half.** `client` and `api`.
- **Effort.** `L`.
- **First test.** Block-contract fixtures reject undeclared tools, assert every
  rendered block cites an allowed source, and verify model-unavailable output
  contains no fabricated background.
