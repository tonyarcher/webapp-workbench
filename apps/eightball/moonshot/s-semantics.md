# S. Cross-software semantics

Part of the [Eightball moonshot](../MOONSHOT.md).

Every hard bug in a multi-software client is a translation bug. A downvote
has no Mastodon equivalent; a boost is not a share; a Lemmy "All" is not a
Mastodon "Federated"; a content warning is not NSFW; the same handle on two
servers is two different people. This theme builds the translation layer
explicitly — a canonical model that preserves software-specific truth
instead of flattening it, capability matrices the UI renders from, and
identity rules that never guess — so themes A through R can be ambitious
without being quietly wrong. Where translation is impossible, the app says
so in the reader's face rather than approximating in silence.

## S1. Canonical object model, lossless by design

- **Why.** The current domain model is LemmyPost with a PieFed adapter
  bending its provider's fields into Lemmy's nouns. That worked for two
  sibling APIs. Mastodon breaks the shape — statuses with visibility,
  boosts wrapping originals, polls, cards, notification-typed objects —
  and bending it further would make every downstream feature a negotiation
  with a lie.
- **What.** A v2 item model in the app: a small canonical core (canonical
  id and URL, author address, published time, body projections, media
  references from M1, counts labelled per-software) plus a preserved
  software-specific extras bag carrying the fields the core deliberately
  does not unify — Lemmy scores and community ids, Mastodon visibility and
  poll state, PieFed's alpha quirks. Providers map wire to model in their
  adapters only; nothing downstream reads raw wire shapes. Migration from
  the LemmyPost shape is adapter-by-adapter with the existing smoke suites
  re-pointed at the new model, and the shared scroll component keeps
  consuming its own item shape through the mapper — its contract changes
  only if a field proves genuinely missing, in which case both consumers
  of the component review it.
- **Half.** `client`, shared-component projection where required.
- **Effort.** `XL`.
- **First test.** The full existing Lemmy and PieFed smoke fixture sets map
  through v2 to the same rendered cards, Mastodon fixtures populate
  extras without touching the core, and a field present on the wire but
  absent from the model fails a completeness assertion until classified.

## S2. The action capability matrix

- **Why.** F4's action bar, G6's drawer, C4's mod actions, and M6's poll
  voting all answer the same question — can this account do this verb to
  this object on this server — and today each would answer it separately,
  inconsistently, or by trial error against a live instance.
- **What.** One capability matrix, built from B1's probe record plus
  per-endpoint answers: rows are verbs (vote up, vote down, favourite,
  boost, bookmark, save, reply, edit, delete, report, block, mute, follow,
  subscribe, poll-vote, media-upload), columns are software and instance
  profile. The matrix is data with fixtures, rendered by every action
  surface in the app; a verb outside the matrix renders disabled with its
  matrix reason. The matrix is versioned with the probe record, so an
  instance upgrade that adds an endpoint updates capabilities on next
  probe without an app release. Unsupported is a first-class, tested state
  — the matrix's most important rows are the ones that say no.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Matrix fixtures per software profile pin every verb's
  state and reason, and three different action surfaces render the same
  disabled-with-reason output from one matrix entry.

## S3. Visibility and audience translation

- **Why.** A Lemmy post is public to the federation by default; a Mastodon
  status chooses among public, unlisted, followers, and direct — and a
  client that presents one "post" button with no audience language will
  eventually publish a followers-only thought to the entire network.
- **What.** Audience is a translation layer with a written table: each
  software's visibility levels, what each level actually promises (who can
  fetch it, whether it federates, whether it appears in timelines and
  search), and the gaps rendered as gaps — Lemmy has no followers-only
  post, a Mastodon direct message is a mention with restricted visibility,
  not an encrypted inbox, and the composer says so. Cross-posting (F6)
  shows each target's audience in its own vocabulary side by side before
  sending. Reading side: visibility labels render on wrapped and boosted
  items so a boosted public post never masquerades as its booster's
  followers-only one.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** The translation table is asserted as data per software
  and level, composers render consequence copy from it, and a boosted
  item's label matches its original's visibility in fixtures.

## S4. Identity resolution without guessing

- **Why.** `@alice@fosstodon.org`, `alice@lemmy.ml`, and a profile URL are
  three addresses that might name one person, two people, or nobody.
  Merging identities by handle similarity is how clients show readers a
  stranger's posts under a friend's name.
- **What.** Identity in this app is the pair (home instance, remote account
  id) — the same key the repo's user-api fediverse link uses for sign-in —
  with acct and URLs as resolvable aliases, never as merge keys. Resolution
  (I2, B5) returns canonical pairs; two pairs that share a username stay
  two accounts unless an ActivityPub id proves sameness, in which case the
  merge is shown to the reader with both addresses named before it sticks.
  Display always shows the full address for remote accounts — the truncated
  "@alice" form is reserved for the account's home instance context and
  never used elsewhere. Account moves (S6) update aliases, not identity.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Identity fixtures: same handle on two hosts stays two
  accounts through search, merge, and follow flows; an AP-id-proven merge
  renders its confirmation with both addresses; display forms per surface
  are asserted.

## S5. Time, language, and locale

- **Why.** Fediverse content arrives timestamped by strangers' clocks,
  tagged (sometimes) with languages, and written in every script on earth.
  A client that renders times as server-local strings, drops language tags,
  or lays out RTL text left-aligned will mislead quietly and constantly.
- **What.** Times normalize at the provider seam to instants (the current
  string passthrough ends), rendered relatively with an exact-time title or
  caption, and edited-at times shown where the software provides them.
  Language tags carry through the model (M1) into J2's filters and E2's
  rendering: `lang` attributes on body regions, correct direction handling
  for RTL content, language-conditional fonts left to the platform stack
  rather than bundled subsets. Emoji presentation follows the platform,
  with custom emoji (B4) as the only images. Date boundaries in search
  operators (I4) interpret in the reader's timezone and say so in the
  query header.
- **Half.** `client` and `shared` for text-direction handling in slides.
- **Effort.** `M`.
- **First test.** Time fixtures across offsets and edit markers render
  correctly in two timezones, RTL and CJK fixtures lay out correctly in
  card and detail, and language tags survive provider mapping end to end.

## S6. Account moves and follow migration

- **Why.** People move instances — a server shuts down, a community
  re-homes, someone migrates for a lighter load. Mastodon carries a formal
  move operation that redirects followers; Lemmy accounts have no
  equivalent. A client that ignores moves strands readers following ghosts
  and misses the people who left loudly.
- **What.** Move signals surface where the software provides them: a moved
  Mastodon account's profile shows its successor with the move date, and
  following the successor is a one-action, confirm-first operation through
  the executing account, never an automatic swap. Followers who arrive via
  the move are shown as the server reports them, not synthesized by the
  client. For Lemmy-family accounts, where no move exists, a profile whose
  posts stopped and whose display name points elsewhere shows the pointer
  as text with the new address resolvable through I2 — the app suggests,
  the reader decides. Bulk migration review rides K3's grid when a reader
  executes several moves at once.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Move fixtures: a moved account shows its successor and
  date, confirming the follow executes once against the right account,
  an unconfirmed suggestion executes nothing, and a Lemmy pointer-only
  move renders as text with a working resolver path.

## S7. Bolt-on companion API: loose coupling by design

- **Why.** A few jobs genuinely want a server: decision-model keys must
  never ship to the browser (P2), settings and lanes want cross-device
  sync (K6), and push that survives a closed tab is easier with somewhere
  always-on to send from. But a required backend would also break what
  makes this client valuable: it works against any instance, self-hosted
  or public, with nothing of ours in the middle. The answer is a bolt-on,
  not a foundation: an optional companion API the client detects, uses
  when present, and never needs.
- **What.** A first-party companion service (its own codebase, its own
  database per the repo's database-per-service rule, authenticated through
  user-api as an OAuth client, `X-Api-Version: 1` on its data routes) that
  the client discovers the same way B1 discovers instances: a capability
  probe returns endpoint groups and a version, and every feature negotiates
  against that record. When the companion is present, P2 scoring runs
  server-side with keys that never reach the browser, K6 settings sync
  upgrades from file transfer to account sync, and push can relay through
  it. When it is absent, version-mismatched, or down, each feature falls
  back to its deterministic local behavior (the P2 floor, file export,
  badge-on-open) and the UI says which mode it is in. Hard boundaries:
  the companion never stores instance passwords or tokens (instance auth
  stays client-direct in the browser's own auth store, except for the
  explicitly delegated accounts of the opt-in relay in S9), never becomes a
  required proxy for instance APIs, and only receives what a feature
  explicitly sends (bounded scoring candidates the reader opted into,
  sync payloads the reader chose to sync). Times Up data is not shared
  into it: the companion holds Eightball settings and queue state only,
  and Times Up keeps its own service and database.
- **Half.** `client` and a new `api` service, decided as its own slice
  with its own sequencing entry; this item is the contract the client
  side is built against either way.
- **Effort.** `XL`.
- **First test.** Negotiation fixtures: companion absent, present, and
  version-mismatched each land the client on the documented feature state
  (floor/local vs server), the probe sends no credentials beyond the
  workbench session, and a contract test asserts no instance token,
  password, or credential-shaped field can appear in any companion
  payload the client sends for the non-relay features named above;
  S9 is the sole scoped exception and has its own custody test.

## S8. Multilingual briefings and locale-honest output

- **Why.** Horizon generates localized briefings for every configured language,
  with localized titles and section headings rather than translated raw
  fragments. Federated feeds mix languages by default, so a Sloup hand often
  mixes English, Chinese, Russian, and more without telling the reader what
  the lattice is doing.
- **What.** A per-reader output language and a per-item language label from
  the canonical model. Profiles may emit a localized title and section
  headings in that language while keeping the source text and original
  language visible. Machine translation is opt-in, marked as such, and never
  silently replaces the headline of a post. Text direction and font fallback
  follow the rendered language.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Mixed-language hand fixtures assert per-item language labels,
  localized headings for the chosen output language, visible original text,
  and correct RTL rendering on an Arabic/Hebrew fixture.

## S9. Optional server-side feed proxy with explicit token custody

- **Why.** Horizon runs as a server-side collector, so it can score, dedupe,
  and enrich without browser CORS limits or per-instance tokens in every tab.
  Eightball currently keeps fediverse OAuth/password sessions in browser
  IndexedDB and runs the multi-source merge in the client; that keeps token
  custody simple but blocks background briefings and cross-device reading.
- **What.** An opt-in companion relay in `eightball-api` that can fetch,
  normalize, and deal a multi-account hand server-side, with account tokens
  stored only in the API's own database under the user's identity, encrypted
  at rest, and never in Silo or `user-api`. This is the sole explicit
  exception to S7's no-instance-credentials boundary and supersedes it only
  for accounts the reader names as delegated; every non-relay companion
  feature keeps S7's contract that no instance token or password ever leaves
  the browser. The browser choice stays explicit: local-only mode keeps
  today's browser custody; relay mode names which accounts are delegated and
  allows revocation that deletes server tokens.
  Cross-origin CORS and rate limits are handled by the relay, with per-source
  circuit breakers and honest error slots unchanged from A1.
- **Half.** `api` and `client`.
- **Effort.** `XL`.
- **First test.** Relay fixtures prove token encryption and revocation, per-user
  isolation, identical canonical merge output against the client proxy on the
  same feed fixtures, and one source's 429 leaving the other sources streaming.
