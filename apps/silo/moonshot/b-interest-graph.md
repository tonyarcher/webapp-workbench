# B. Interest graph without history

Part of the [Silo moonshot](../MOONSHOT.md). Container: #639.

The hard per-user interest graph is Silo's highest-value data: enabled interest
keys and weights, mutes, and a handful of lane source refs. It is also the
easiest place to leak storage, because every publish and every feedback event
tempts us to keep a row. This theme keeps the broker's value and removes the
history: hard caps per user, compact aggregates instead of a signal log, and a
single revisioned current snapshot.

## B1. Bounded snapshot caps per user

Tracked as #646.

- **Why.** Context writes validate field lengths but list sizes are effectively
  unbounded. One user's context could grow the broker's per-user footprint
  without limit. Low-noise storage needs a hard ceiling.
- **What.** Name and enforce max counts for interests, muted keys, and source
  refs, plus a max serialized snapshot size at the context write endpoint.
  Reject over-cap with 400 or truncate to documented top-K sorted order; pick
  one rule and test it. Document worst-case bytes per user in
  `apps/silo/api/AGENTS.md` and the moonshot. No new table.
- **Half.** `api` and docs.
- **Effort.** `S`.
- **First test.** MockMvc/service test rejects or truncates above-cap
  snapshots; a max valid snapshot stays under the documented byte budget.

## B2. Compact aggregates instead of raw signal log

Tracked as #652.

- **Why.** `interest_signals` currently stores one snapshot row per current
  interest on each publish, duplicating `interest_nodes`, and nothing reads it.
  Adding raw Eightball feedback events would make that noise worse.
- **What.** Replace it with one bounded aggregate row per (user, kind, key):
  counts, last action, updated_at (and decayed weight if needed). Cap keys per
  user and prune inactive aggregates. No titles, URLs, bodies, or event
  history. The migration retires the old table after saving nothing it does not
  need. Feedback updates upsert aggregates only.
- **Half.** `api` and a Flyway migration.
- **Effort.** `M`.
- **First test.** Service test fires many updates for one key and proves one
  row per key and a fixed row bound per user; migration test removes the old
  snapshot table; no raw event table grows.

## B3. Revisioned snapshot without history

Tracked as #650.

- **Why.** The publisher replaces a user's whole snapshot, which races between
  partial updates and hides staleness from readers. Keeping old revisions would
  solve freshness by growing storage; we want freshness without history.
- **What.** Add a single revision/etag counter on `interest_contexts` and
  conditional writes (revision or `If-Match`), with optional per-section
  replace for nodes, mutes, and source refs. Stale writers get 409 and
  republish. Store only the current snapshot plus its revision; never retain old
  versions. Refs absent from the latest publish are deleted on replace. Update
  the Times Up publisher to handle 409 and retry.
- **Half.** `api` and `times-up`.
- **Effort.** `L`.
- **First test.** MockMvc test proves partial replace preserves untouched
  sections, a stale revision returns 409, and no extra snapshot rows remain
  after replace; publisher test retries after 409.
