# K. Organize and own your data

Part of the [Eightball moonshot](../MOONSHOT.md).

Fediverse identity is portable by design: an account is an address, follows
are lists, and another client should be able to take over a reader's whole
setup without a negotiation. Today this app's organization is one server's
settings blob and a per-instance auth store. This theme makes the reader's
own structure — saves, collections, follows, settings — a first-class local
object with honest provenance per software, importable and exportable in
full. The rule that runs through every slice: export files contain no
tokens, no passwords, and nothing a server would consider a credential,
because the file's whole job is to be safe to keep.

## K1. One saved folder across software

- **Why.** Lemmy saves, Mastodon bookmarks, and Mastodon favourites are
  three names for "keep this", and a reader active on both softwares must
  currently remember which verb they used where. Memory is not an
  organization system.
- **What.** One saved surface merges Lemmy-family saved posts, Mastodon
  bookmarks, and Mastodon favourites, each entry badged with its software,
  its saving account, and its verb on the server. Saving from any surface
  writes to the object's own software through F4's action bar and patches
  the merged view from the response. Entries whose originals were deleted
  or made private render as tombstones with the reader's cached copy
  available through I6, labelled cached. Bulk export of the saved set rides
  K4. Ordering is by saved time by default with a by-published alternative,
  and the choice is a view setting, not a migration.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Merged fixtures from all three save flavours render with
  correct verb badges, a deleted original shows its tombstone plus cached
  copy path, and unsaving from the merged view writes only to the owning
  software.

## K2. Boards: local collections that outlive instances

- **Why.** "Things for the project", "recipes from every server", "the
  thread where the answer was buried at reply forty" — readers build these
  collections in their heads today because no client offers a container
  that is not owned by one server's data model.
- **What.** Named boards are local-first ordered collections of canonical
  object references (ActivityPub id or web URL), each entry carrying an
  optional reader note and the provenance of how it was added. Boards are
  arrangeable by drag or keyboard, searchable, and openable as a reading
  lane through A3's machinery. A board entry whose object moved or vanished
  shows its tombstone state without breaking the board's order. Boards
  export as a plain ordered list of canonical links plus notes, and import
  back with a review step, because a board file from a friend is data to
  review, not commands to execute.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Board round-trips through IndexedDB preserve order, notes,
  and tombstones; a board opened as a lane pages its entries; and an
  imported board lands in review before it lands anywhere else.

## K3. Import follows and subscriptions, review first

- **Why.** Switching clients is where follow graphs go to die: re-following
  two hundred accounts by hand is the reason nobody switches. The fediverse
  already standardizes the escape hatches (Mastodon's following export,
  Lemmy's subscribed list), and every one needs a review step before a
  single follow executes.
- **What.** Import accepts a Mastodon following export, a Lemmy subscribed-
  communities export in the documented shapes this app's K4 writes, and a
  plain handle list. The parser normalizes, dedupes, and cross-checks each
  entry against the target account's current follows, then presents a
  review grid: already following, new, unresolvable, wrong-software. Bulk
  accept, skip, and override actions mirror the import-workbench pattern
  this repo proved in Times Up, with progress, cancellation, and a
  restart-safe queue — executing four hundred follows mid-closure should
  resume where it stopped. Nothing executes from the parser alone.
- **Half.** `client` and `db`.
- **Effort.** `L`.
- **First test.** Parser fixtures per format: dedupe, unresolvable, and
  already-following classifications are exact, a cancelled run resumes,
  and no follow executes before review confirmation.

## K4. Full export, versioned and credential-free

- **Why.** Portability you cannot verify is a promise, not a feature. The
  reader's follows, lists, saves, mutes, boards, lanes, and settings are
  the app's most valuable local data; if they cannot leave cleanly, the
  app is a roach motel with good scrolling.
- **What.** One export action writes a versioned archive: JSON for machines
  and line-oriented text for humans, carrying lanes, boards, saved
  searches, mute rules, follows-per-account as handles and community
  addresses, list memberships, and settings — and provably no tokens,
  passwords, client secrets, or push keys, asserted by a test that scans
  the archive shape for credential fields. Importing an archive is a K3
  review by another name: conflict-aware re-import that reports what was
  added, skipped, and changed per section, with a dry-run count before any
  write. Schema versions are named in the file and in the import dialogue,
  and unknown-newer versions refuse with an upgrade message.
- **Half.** `client` and `db`.
- **Effort.** `L`.
- **First test.** Golden archive fixtures round-trip export-import-export
  identically, the credential scan test passes on every export shape, and
  a conflicted re-import reports exact add/skip/change counts.

## K5. Account switcher polish

- **Why.** The app already stores per-instance Lemmy sessions and can switch
  servers, but accounts are identified by hostname text and switching wipes
  feed state. Multi-account fediverse life (work instance, personal
  instance, the alt) needs switcher affordances an expert can drive without
  reading a manual.
- **What.** Every connected account gets a durable identity chip: avatar
  from the account's server profile, acct or username, software glyph,
  instance host, and its own unread badge from H3. The switcher lives in the
  scroll header and settings, switches lanes' executing account without
  destroying other accounts' caches (the A1 merger keeps per-source state),
  and re-auth prompts (B3, N2) attach to the specific account that failed.
  Removing a server removes its sessions, lanes' sources flagged, and
  cached items offered for purge in one explicit action. Default-account
  and write-account preferences are separate settings, because reading as
  one account and posting as another is a legitimate configuration this UI
  must not argue with.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Switcher DOM tests per account state (signed in, expired,
  anonymous), cache survival across a switch asserted in db smoke tests,
  and server removal leaving zero dangling lane sources.

## K6. Cross-device settings by file

- **Why.** The reader's lanes, mutes, and preferences live in one browser's
  IndexedDB. A second device gets a newborn app, and "log in everywhere and
  rebuild" is the tax that makes multi-account setups stay single-device.
- **What.** Version one is honest file transfer: settings and organization
  objects (K4's archive minus the follow-execution machinery) export to a
  file and import on another device behind the same review and conflict
  reporting as K4, with per-device fields (push subscriptions, cache
  anchors, media policy) excluded by name and listed as excluded. A
  first-party sync service is explicitly not this slice: it would need its
  own API, its own database, and an identity story, and theme sequencing
  records it as a later decision rather than smuggling it into a settings
  file.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Export-import across two fixture profiles preserves lanes,
  mutes, and preferences while provably excluding device fields, and a
  conflicting import reports per-section outcomes.
