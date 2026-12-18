# A. Lean library

Part of the [Silo moonshot](../MOONSHOT.md). Container: #642.

The global library is Silo's largest table set and its easiest place to
accumulate noise. Times Up imports feed and article metadata so Silo picks can
answer Eightball's Wire without the browser holding the RSS corpus. That job
needs a recent window of slim rows, not every article ever seen and not five
copies of the same feed. This theme shrinks what is stored and what is sent:
retention with pruning, body-free read shapes (#599), explainable picks with a
hard payload ceiling, and one canonical row per feed URL.

## A1. Feed and article pruning

Tracked as #645.

- **Why.** Without a lifecycle, old articles, dead feeds, and orphan rows stay
  forever. Low storage overall means the broker keeps only the recent working
  window picks actually use.
- **What.** Name the retention window and row caps for imported articles and
  feeds. Add a scheduled prune bean (`@Scheduled` or `SmartLifecycle`,
  stops on dispose) that deletes articles older than the pick window and drops
  feeds with no recent articles when configured. Soft source refs from active
  user contexts stay readable as unavailable, so never delete a library row a
  context still points to. Expose pruned counts in the stats endpoint. Document
  the policy. No new table.
- **Half.** `api` and `deploy`.
- **Effort.** `M`.
- **First test.** Service test with a fixed clock prunes only rows past the
  boundary and keeps referenced rows; lifecycle test proves prune stops on
  context close.

## A2. Slim article read model

Tracked as #647.

- **Why.** `/articles` and `/articles/picks` still return `summary`,
  `excerpt`, `image`, and other body-adjacent fields. Storing and sending
  them contradicts the body-free broker contract (#599) and inflates both rows
  and responses.
- **What.** Coordinate with #599 and define the slim article shape: id, feedId,
  title, link, domain, publishedAt, plus pick score/reasons. Remove summary,
  excerpt, image, and other body-adjacent fields from pick payloads and new
  writes; keep legacy read compatibility only until consumers drop it. Update
  the Times Up import to send only the slim shape. No bodies, no summaries, no
  excerpts in Silo.
- **Half.** `api`, `times-up` import, and docs.
- **Effort.** `M`.
- **First test.** MockMvc asserts pick JSON contains only slim keys; import
  test ignores or rejects body fields; Eightball fixture parses the slim
  payload.

## A3. Pick reasons and payload ceiling

Tracked as #649.

- **Why.** Picks are the main cross-app read. Every extra field costs bandwidth
  and tempts consumers to rely on non-broker data, while an empty reason string
  leaves Eightball cards unexplained.
- **What.** Every pick returns `reasons[]` with stable codes (`term`,
  `recent`) and bounded matched terms, no hidden scores or extra metadata. Add
  a named serialized-size or row ceiling to `/articles/picks` at max limits.
  Eightball renders cards and why chips from this shape only; its contract
  fixture mirrors the keys.
- **Half.** `api` and `eightball`.
- **Effort.** `S`.
- **First test.** Service/MockMvc asserts every pick has a non-empty reason and
  a max-limit response stays under the ceiling; Eightball smoke test parses
  reasons and renders chips.

## A4. Feed identity and duplicate cleanup

Tracked as #648.

- **Why.** Duplicate feed rows from URL variants create duplicate articles and
  repeated picks, adding noise to the library and the Wire. Feed identity
  should be one canonical row per URL, like Times Up's global pool.
- **What.** Normalize feed identity on import (case, whitespace, trailing
  slash, host/scheme rules using existing URL parsing; no new dependency) and
  upsert on canonical xmlUrl. Add a migration/backfill that merges duplicate
  feed rows into the oldest id and repoints their articles. Reject or merge
  collisions in `ImportService`.
- **Half.** `api` and a Flyway migration.
- **Effort.** `M`.
- **First test.** Service test proves URL variants collapse to one feed and
  articles keep their rows; migration test merges two duplicate feeds without
  losing articles.
