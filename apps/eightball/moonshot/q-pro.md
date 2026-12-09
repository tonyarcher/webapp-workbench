# Q. Pro treatment

Part of the [Eightball moonshot](../MOONSHOT.md).

Most readers will never open a command palette, moderate a community, or
multiselect forty items. The ones who will are the readers who keep the
fediverse's rooms swept, and they currently keep a second client open for
the privilege. This theme borrows Times Up's pro layer — one command
surface, a real keyboard map, bulk actions in list mode — and points it at
the fediverse's power jobs: getting anywhere in one keystroke chord,
moderating from the same thumb that reads, and acting on batches without
losing the per-item judgement the calm themes insist on.

## Q1. Command palette

- **Why.** A multi-account, multi-software app has a navigation explosion:
  lanes, accounts, communities, tags, searches, settings, composers. Tabs
  and drill-downs scale badly past a dozen of each; a palette scales.
- **What.** One palette (keyboard shortcut and a header button) over
  everything addressable: go to lane, account, community, tag, saved
  search, or inbox; switch account; compose post, status, or reply; mute
  this author; mark inbox read; open settings and help. Entries carry their
  provenance (account, software, instance) so "mastodon.social home" and
  "lemmy.ml All" never collide into one row. Fuzzy matching runs locally
  over names, handles, and lane names only — the palette never searches
  the network while typing. Destructive commands are listed but confirm
  through F6 before executing, never on palette enter.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Palette fixtures over a mixed multi-account catalogue:
  ranking puts exact matches first, provenance disambiguates collisions,
  and a destructive entry routes through its confirmation.

## Q2. The keyboard map, complete and visible

- **Why.** Times Up's O2 lesson was that a command surface nobody can
  discover is a private feature. D3 gives the scroll its keys; this slice
  makes the whole app keyboard-operable and the map itself visible.
- **What.** Every surface — inbox, detail, profiles, composers, settings,
  moderation — completes the keyboard map begun in D3: the same
  single-key verbs, list navigation keys, and global chords for palette,
  account switch, and inbox. The map is remappable only where remapping is
  trivially safe (the palette chord), and fixed elsewhere with the map
  printed in the help surface from T1 and reachable in place ("press ?")
  from any screen. Focus order follows reading order, focus is visible
  everywhere per the repo floor, and dialogs trap and restore focus under
  the same rules as mouse paths. No feature from themes F through H is
  mouse-only.
- **Half.** `client` and `shared`.
- **Effort.** `M`.
- **First test.** A keyboard-only walkthrough test per surface completes
  the surface's primary job with focus assertions, and the shortcuts sheet
  lists every binding the walkthrough used.

## Q3. Moderator workbench

- **Why.** C4 puts mod actions on the objects moderators already touch. The
  workbench is the other half of mod life: the queue itself — reports,
  removals to review, quiet communities needing a look — assembled across
  every community the account moderates, on every server it mods on.
- **What.** A queue surface merging, per mod account: Lemmy and PieFed
  report and modlog-derived work where the APIs expose it, Mastodon's
  moderation-adjacent surfaces through the account's own permissions
  (reports filed against accounts you moderate on that instance). Each
  entry opens its object with C4's actions in place, shows the deciding
  rules context from C5, and lands in the local audit history on decision.
  Cross-instance modding is labelled per entry — whose rules, whose
  instance, whose account acts — because mods moderate under the target
  community's rules even when their client is somewhere else. Accounts
  without roles see the empty workbench, not an error.
- **Half.** `client`.
- **Effort.** `L`.
- **First test.** Workbench fixtures across two mod accounts on two
  softwares: queue merge, per-entry provenance, action permission gating,
  and audit-line writes all asserted.

## Q4. Bulk actions in list mode

- **Why.** List mode is where filing happens. Hiding, saving, or marking
  read thirty items one tap at a time is the difference between doing the
  triage from themes H and J and merely intending to.
- **What.** Multi-select in list mode: select by tap, shift-range, or
  keyboard extension; act in bulk on the software-correct verbs — mark
  read where markers exist, save or bookmark, hide with J4 durations,
  apply a mute rule to the batch's dominant author or domain after review.
  Every bulk action previews its exact count and its per-software split
  before executing ("12 items: 9 Lemmy saves, 3 Mastodon bookmarks"), then
  executes per-item through the same provider paths as single actions,
  reporting partial failures per item instead of rolling back the batch.
  Selection lives in the list surface only; scroll mode keeps D1's
  one-item grammar.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Bulk fixtures across softwares: preview counts, partial
  failure reporting, and a rolled-back-none guarantee on mid-batch errors
  are all asserted.

## Q5. Deep links and share intents

- **Why.** The fediverse's links are its API: every object has a canonical
  address other clients can open. A client whose routes cannot name an
  object — and today routes name only a numeric community id on one
  instance — cannot be linked to, shared into, or handed off from.
- **What.** Hash routes address everything: lane, object detail, profile,
  group, tag, inbox entry, composer drafts. Copy-actions offer the
  canonical web URL and the ActivityPub id as separate flavours (E6), and
  OS share-target receiving opens a chooser sheet naming every account
  that could receive the shared text or link, routing the eventual send
  through F5's outbox to the right software's composer. Inbound deep links
  to objects on unconnected servers route through I2's resolver, ending
  either in the object or in its honest failure copy. Routes never embed
  tokens or account credentials in any form.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Route fixtures per object kind round-trip
  generate-parse-restore, a share intent lands in the named account's
  composer only, and a remote deep link resolves or explains itself.
