# C. Lemmy and PieFed depth

Part of the [Eightball moonshot](../MOONSHOT.md).

Mastodon compatibility must not turn the app into a Mastodon client with a
Lemmy skin that quietly rotted. Today the Lemmy and PieFed providers are
read-only: timelines, communities, site, and login. This theme finishes the
job in both directions — the reading depth Lemmy and PieFed already expose
(thread trees, instance rules, moderator surfaces) and the write actions both
APIs support, each probed per instance and disabled with a reason where an
instance or a software does not offer it. The existing discipline carries
over unchanged: GET for reads, POST bodies for writes through the shared
helpers, DB-first cache updates, and every closed-over parameter — instance,
software, account, sort, filter — in every cache key.

## C1. Post detail and comment trees

- **Why.** A post card shows a comment count and then stops. The conversation
  is the content on Lemmy, and today the app cannot show a single reply. Every
  other theme that touches discussion — notifications, participate, triage —
  needs one thread reader to stand on.
- **What.** A detail view for a Lemmy or PieFed post loads the comment tree
  with parent context, collapsible subtrees, and depth-aware indentation that
  survives long threads. Comment sorts the APIs offer (hot, top, new, old,
  controversial where present) switch without losing scroll position in the
  tree. Deleted and removed placeholders render as placeholders, never as
  blank gaps or leaked bodies. "Load more replies" pages at subtree roots
  instead of the whole thread. The same view shape serves Mastodon from
  theme E, with each software's tree rules kept separate underneath.
- **Half.** `client`.
- **Effort.** `L`.
- **First test.** Thread fixtures with deep nesting, deleted comments, and a
  paged subtree: collapse state, placeholder rendering, and sort switching
  are asserted in DOM tests, and a smoke test pins the tree mapping from
  both providers.

## C2. Lemmy write actions

- **Why.** The app can log in and then do almost nothing with the login:
  voting, saving, subscribing, and commenting are all absent, so the session
  only personalizes feed types. A reader who must leave to vote will leave.
- **What.** The Lemmy provider gains the write surface the API already
  exposes: post and comment votes, save and unsave, community
  subscribe and unsubscribe, user and community blocks, post and comment
  creation and editing, and reports. Every action is optimistic only where
  the cache update is reversible in one step. Local intent lands in the
  database first (outbox record, draft, or cache entry to patch), per the
  app rules; the instance write follows, and the TanStack cache patches
  from the response — or rolls back to the database record on failure,
  leaving the failed intent visible for retry rather than half-applied.
  Anonymous and expired-session states disable actions with a sign-in
  affordance instead of firing requests that 401. Instances that disable
  downvotes, registration, or posting show those controls absent, not broken.
- **Half.** `client` and `db`. Session handling reuses the existing auth
  store; no new credential types appear.
- **Effort.** `L`.
- **First test.** Mocked-fetch provider tests for vote, save, and subscribe
  round-trips, plus a DOM test proving controls render disabled with reasons
  when signed out, and optimistic updates roll back on a rejected write.

## C3. PieFed write parity, probed not assumed

- **Why.** PieFed speaks a Lemmy-shaped alpha API, and "shaped like" is doing
  heavy lifting. Some writes exist, some differ in payload, some are absent.
  Guessing makes PieFed the flaky sibling forever.
- **What.** Each write action from C2 gets probed on the PieFed provider:
  supported actions map through the same capability matrix as theme S and
  light up in the same UI; unsupported ones render disabled with the reason
  the probe found. The alpha API's drift is treated as a property of the
  provider, recorded in fixtures per action, so an upstream change fails a
  smoke test instead of a reader's evening. Nothing in the UI branches on
  the software name; it branches on capabilities the provider reported.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** A per-action capability fixture set for PieFed: every C2
  action is classified supported or unsupported with the wire reason, and
  the DOM renders both states.

## C4. Community and moderator surfaces

- **Why.** Moderators live in Lemmy and PieFed full-time, and the app already
  has a ModeratorView feed type that leads nowhere. A mod who must keep a
  second client open will never open this one.
- **What.** When the signed-in account holds moderator roles on an instance,
  the app surfaces them honestly: the moderator feed becomes a queue, pinned
  and distinguished states render on posts, and mod actions the API offers —
  pin, remove, lock where supported — appear only for communities the account
  actually moderates. Role detection comes from the site and moderator-list
  data the providers already half-read, cached with the same key discipline
  as everything else. Mod actions confirm in place and write an audit line to
  local history, so "what did I just remove" is answerable without leaving
  the app.
- **Half.** `client`.
- **Effort.** `L`.
- **First test.** Role fixtures: a plain account sees no mod surface, a
  community mod sees actions only on their communities, and an instance-wide
  mod sees the full queue. DOM tests cover the confirm step.

## C5. Instance rules and about surface

- **Why.** Every federated app asks readers to respect an instance's rules
  while hiding the rules two taps deep in a web page on another origin. New
  readers federate badly for exactly this reason.
- **What.** Each server gets an about surface fed by the site data the
  providers already fetch: rules, description, version, registration state,
  and the instance's own identity links. Rules appear at first sign-in and at
  first post to that instance, not only in settings. PieFed's site shape maps
  onto the same surface with its missing fields shown as missing. The about
  surface also carries the trust signals from theme N, so "is this a place I
  want an account" is answerable inside the app. Cross-software posture signals beyond this
  software's own rules live on this same surface via N3.
- **Half.** `client`.
- **Effort.** `S`.
- **First test.** Fixtures for a rules-bearing Lemmy site and a rules-less
  PieFed site render the same surface without invented content, and the
  first-post prompt shows the rules for the target instance.

## C6. API evolution watch: Lemmy v4 and drift fixtures

- **Why.** Lemmy's API is moving from v3 toward v4, and instances will run
  mixed versions for years. The current provider hard-codes v3 paths and a
  handful of tolerated response quirks. The next drift will arrive as user
  bug reports unless the app watches for it.
- **What.** Probing records the API generation an instance speaks, the way B1
  records Mastodon capabilities. The Lemmy provider serves both generations
  behind one mapping layer, with generation-specific shapes quarantined in
  the provider. Recorded-shape fixtures — sanitized, credential-free — pin
  each generation's post, community, comment, and site payloads, in the
  smoke style the repo already uses. A new generation that answers the probe
  but matches no known shape degrades to the unsupported card with the
  version named, never to a half-mapped feed.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Fixture sets per generation map to identical domain objects
  for the shared fields, and an unknown generation produces the unsupported
  state with its version string intact.
