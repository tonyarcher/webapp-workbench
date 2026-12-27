# P. Ambient assistance

Part of the [Eightball moonshot](../MOONSHOT.md).

Times Up's rule for its decision model is worth importing whole: the model
classifies, scores, and selects existing items; it never writes prose,
never invents facts, and its keys never live in the browser. This app is
client-only today, so every slice here is gated on that honesty — ranking
help arrives only where a first-party server-side decision path exists,
with a deterministic local fallback that is good enough to ship without
it. What the model may do is narrow: explain why an item is here, order a
bounded queue the reader already asked for, and triage candidates a human
confirms. What it may never do is follow, mute, post, or rank the whole
fediverse into a feed the reader cannot audit.

## P1. Why-this-item signals, extractively

- **Why.** In a merged lane, "why am I seeing this" is a real question:
  because an account you follow boosted it, because it trends on its home
  instance, because it matches a saved search, because it is simply new.
  A shrug where an answer exists reads as manipulation.
- **What.** Every item in a merged lane can state its typed reasons from
  local, checkable facts: followed author, boost by a followed account,
  trending on instance X, matches saved search Y, from a pinned lane
  source, near-duplicate of an item you saved. Reasons are assembled from
  data the client already fetched, rendered as chips with the source named,
  and cached with the item. No model call is needed for v1 and none is
  made; if P2 later scores items, its score joins the reason list as one
  more labelled input with its threshold visible. A reason that cannot be
  substantiated from fetched data is not shown.
- **Half.** `client`.
- **Effort.** `S`.
- **First test.** Reason fixtures per signal kind render the right chips
  with sources named, an item with no provable reason shows none, and
  reasons survive a lane re-render unchanged.

## P2. Jev-ranked catch-up queue, with a deterministic floor

- **Why.** A6's catch-up budget picks by time. When the reader asks for
  "the important five minutes", a bounded candidate set — unread mentions,
  lane heads, trending items — is exactly the shape a decision model
  judges well, and exactly the shape that must degrade gracefully.
- **What.** Where a server-side decision path is configured, bounded
  candidate batches from the reader's own lanes are scored by the decision
  model (the repo's Jev discipline: batched questions, thresholds in code,
  quota respected, no keys or prompts in the client) and the queue orders
  itself by score with the score and its inputs visible per item. Without
  that path — the default in this client-only app — the queue floors at
  the deterministic order: mentions first, then followed authors, then
  lane-head recency, which is the A6/J5 order restated. Enabling the
  scored path never changes what the floor order would have included, only
  its ordering, and the queue header says which mode built it.
- **Half.** `client`, plus a server-side decision endpoint only if a
  first-party service adopts it deliberately under theme sequencing.
- **Effort.** `L`.
- **First test.** Queue fixtures in both modes: floor order is exact, scored
  order respects a fixture score set, a model outage falls back to the
  floor with the header saying so, and no request carries a model key.

## P3. Coverage balance for a fediverse diet

- **Why.** Times Up's coverage meter nudged readers out of single-outlet
  habits. The fediverse equivalent is narrower and more structural: all
  Lemmy, one instance, one language, three loud accounts — a diet problem
  no single server can see, because each server only sees its slice.
- **What.** A local balance meter over the reader's own fetched items:
  share by software, by instance, by language, and concentration in the
  top authors, computed on-device from lane data already fetched, with the
  window and sample size stated. Nudges are suggestions with receipts
  ("82% of this week's items came from one instance; two quieter servers
  you follow posted 14 items"), never scores of the instances themselves
  (N3 applies: no judgements, just the reader's own distribution).
  Nothing leaves the device; there is no cross-user graph to compare
  against and none is built. A reader-invoked Shake on this surface
  surfaces one neglected item or quiet followed account from local data:
  deliberate, opt-in sampling, never a ranking.
- **Half.** `client`.
- **Effort.** `S`.
- **First test.** Balance fixtures compute exact shares over a mixed
  multi-software library, the nudge copy matches the computed numbers, and
  a single-server library renders the one-line truthful version.

## P4. Duplicate judgement assistance

- **Why.** J3's fuzzy clustering is deliberately conservative, which means
  borderline pairs — same story, retitled; same image, new caption — pile
  up as judgement calls the reader makes forty times a day.
- **What.** Borderline candidate pairs from J3's pass can be scored by the
  decision model where the P2 path exists, under the same discipline:
  batched, thresholded in code, deterministic floor below. The cluster UI
  shows the score's effect plainly ("looks similar — grouped" with an
  ungroup action), and the threshold is a named constant with a comment,
  per repo convention. Below the configured path or threshold, the pair
  stays ungrouped and visible, exactly as J3 ships today. Scores never
  merge canonical identities — A4 remains the only dedupe that collapses
  by identity; this only suggests resemblance.
- **Half.** `client`, scored path gated as in P2.
- **Effort.** `M`.
- **First test.** Candidate-pair fixtures at, above, and below threshold
  group, show, and decline respectively, the ungroup action restores
  order, and floor mode groups nothing the deterministic pass did not.

## P5. Suggested triage batches, human-confirmed

- **Why.** Follow graphs and mute lists rot quietly: the account you
  stopped reading, the topic week that ended. A model that proposes a
  review batch — "these eight accounts have not posted in months", "these
  twelve items share a phrase you have started muting manually" — turns
  maintenance into a ten-minute chore instead of an archaeology project.
- **What.** Proposal batches assembled from local signals only: follow
  recency and volume from fetched data, manual hide patterns from J4,
  mute-rule near-misses from J1 test drives. Where the P2 path exists, the
  decision model may rank proposals inside a batch; it may not add
  proposals the local signals did not generate. Every batch lands in the
  K3-style review grid with per-row accept, skip, and override, and
  executing a batch writes only through the same provider verbs as doing
  it by hand. No batch executes itself, on a timer or ever.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Proposal fixtures generate exact batches from signal
  fixtures, a ranked batch provably contains no proposal outside the
  local signal set, and execution requires the review confirm step.

## P6. Editorial processing profiles for Sloup

- **Why.** Horizon's central idea is that a release announcement, an engineering
  deep dive, and a market update deserve different rubrics and different output
  shapes. Sloup currently has one dealer, one source-mix target, and one verse
  voice for every dispatch. A reader who wants terse tech-news context plus
  finance impact plus aggressive fediverse wit cannot express that as one slider.
- **What.** Reusable, user-selectable profiles: each names a content domain, a
  match prompt, a 0-10 analysis rubric, a score cutoff, a per-profile quota, and
  an output contract (for example summary, why-it-matters, takeaway, or verse
  style). Every canonical item resolves to one profile — explicit source
  profile first, then an on-device model match from candidate profiles, with a
  deterministic keyword/rule fallback when the built-in browser model is absent
  (`browser-llm`). Digest selection dedupes repeated coverage within a profile,
  applies the cutoff and quota, then fills the hand. Profile definitions are
  data in the app or synced settings, not hardcoded per source, and never carry
  credentials or personal thresholds.
- **Half.** `client` and `db`.
- **Effort.** `L`.
- **First test.** Profile contract validator and fixtures: each item resolves to
  exactly one profile, thresholds and quotas bind across a skewed pool, analysis
  JSON invalid responses retry once then fall back to a null score, and a
  deterministic floor produces the same hand with the model disabled.
