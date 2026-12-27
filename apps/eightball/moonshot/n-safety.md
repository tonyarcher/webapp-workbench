# N. Safety, privacy, and protocol hygiene

Part of the [Eightball moonshot](../MOONSHOT.md).

A fediverse client handles other people's hostile-tolerant infrastructure
for a living: arbitrary instance HTML, markdown from strangers, emoji
shortcodes, URLs designed to look like other URLs, and tokens for every
server the reader trusts. The app already has the seeds of the right
discipline — a safe-URL allow-list on every derived href and src, strict
provider mappers that reject unexpected shapes, timeouts on every request —
and this theme turns seeds into a stated, tested policy that every new
provider and surface inherits. Nothing here is glamorous. All of it is the
difference between a client people can safely give their accounts to and
one they should not.

## N1. safeUrl and sanitizer, second edition

- **Why.** safeUrl today allows http and https and rejects the rest, which
  stops the javascript: class of bug and nothing else. Mastodon HTML brings
  class attributes, data fields, and link structures Lemmy markdown never
  had; a sanitizer built for one dialect will leak through the other.
- **What.** One rendering policy for both dialects (E2): an allow-list
  sanitizer for Mastodon HTML stripping scripts, handlers, forms, and
  unsafe schemes while preserving fediverse semantics — mentions, links,
  emoji images with alt text, paragraph structure — and the existing
  markdown path for Lemmy bodies held to the same output rules. Every
  rendered link carries rel="noopener noreferrer" when it opens a new tab,
  per the repo accessibility floor. The hostile-fixture suite from E2 is
  the contract: new provider fields join the renderer only with fixtures
  proving they render inert when malicious and intact when benign. Presentation of the sanitized output (collapses, typography) is
  E2's slice; N1 owns the policy that makes it safe.
- **Half.** `client` and `shared`, where URL safety already lives in both
  places and must stay one policy.
- **Effort.** `M`.
- **First test.** Hostile fixtures per dialect assert inert rendering, and
  every link in rendered fixtures is checked for scheme and rel treatment.

## N2. Token custody across software

- **Why.** The app stores Lemmy JWTs per instance in IndexedDB today, and
  Mastodon OAuth tokens will join them. Tokens handled casually — logged,
  exported, sprayed at the wrong host — are the one unrecoverable failure a
  client can commit against its reader.
- **What.** A stated custody policy, implemented at the auth-store seam:
  tokens live only in the auth store, keyed by host and account, for the
  default local-only mode; they are never logged, never exported (K4's
  credential scan enforces), never sent to a host other than the one that
  issued them (except for the explicitly delegated accounts of S9's opt-in
  relay, which stores them encrypted in `eightball-api`'s own database and
  deletes them on revocation), and never attached to a probe of an unadded
  host (N4). S9 is the sole exception to this custody policy. Mastodon sessions display their granted
  scopes from B3 and offer revoke-on-logout; Lemmy sessions display their
  account and instance. A 401 from a write path marks exactly that account
  expired and prompts re-authentication for it (K5), instead of the app
  silently continuing anonymous or, worse, retrying another account's
  token against the wrong server.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Custody tests: exports contain no credential fields, log
  capture on error paths contains no tokens, a cross-host request provably
  carries no Authorization header, and a 401 marks only the owning account.

## N3. Instance trust signals, shown not judged

- **Why.** Readers choose instances on vibes because clients show them
  nothing else. The app cannot certify an instance's trustworthiness, but
  it can faithfully display what the instance publishes about itself and
  stop hiding the signals that exist.
- **What.** The C5 about surface (rules and identity live there) also carries the trust signals each software
  publishes: registration and approval state, instance rules, software and
  version, published federation posture where nodeinfo or the instance API
  exposes it, and contact information where provided. Missing signals
  render as missing — "this instance does not publish its rules" is a
  sentence the UI can say. No trust scores, no red-amber-green judgements,
  no client-invented reputation: the moment the app starts scoring
  instances it becomes an unaccountable moderator. Signals refresh with the
  site query's existing stale discipline and are labelled with their
  fetched-at time.
- **Half.** `client`.
- **Effort.** `S`.
- **First test.** About-surface fixtures per signal combination, including
  the everything-missing instance, assert the displayed facts match the
  fixture exactly and absence is labelled absence.

## N4. Probing discipline for a browser client

- **Why.** This app asks arbitrary hosts to identify themselves, on behalf
  of a reader who typed (or pasted) the hostname. A client that probes
  carelessly becomes a confused deputy; a client that hides probe failures
  behind spinners becomes unusable. The current probe already normalizes
  hosts and times out; the policy around it needs stating.
- **What.** Probing rules, written once and applied in B1, L1, and L6:
  hostnames normalize through the existing normalizer and must contain a
  dot or be localhost; probes are credential-free GETs with the shared
  timeout and no redirect following beyond the instance's own canonical
  host; responses are size-capped before parsing; TLS is required for
  everything except loopback development hosts. CORS failures — the most
  common real-world probe outcome — render as their own named state
  ("the instance exists but its API cannot be called from a browser"),
  with copy that distinguishes dead host from browser-blocked host.
  Credentialed requests only ever go to added servers under added accounts.
- **Half.** `client`.
- **Effort.** `S`.
- **First test.** Probe-policy fixtures: malformed hosts, redirect loops,
  oversized bodies, CORS-shaped rejection, and plain-HTTP non-loopback
  each land on the named state with no credential sent anywhere.

## N5. Report flows that reach a human

- **Why.** Reporting is the fediverse's immune system, and a client that
  makes reporting hard — or files reports into the void with no categories
  and no confirmation — trains readers to either tolerate abuse or leave.
- **What.** Report actions on posts, comments, statuses, accounts, and
  groups, implemented per software through each provider's real report
  surface: Lemmy's report endpoints, Mastodon's report API with its
  category and forward-target options where the instance supports them,
  PieFed's probed subset. The report composer states who receives the
  report (the content's home instance, the reader's instance, or both
  where the software forwards), collects the software's own fields without
  inventing others, and confirms with the receiving instance named. A filed
  report is recorded locally with its target and time, and the same object
  offers the client-side hide and block verbs from G6 and J4 in the same
  breath, because reporting and protecting yourself are separate acts the
  reader may want both of.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Report fixtures per software and target kind: payload
  shapes round-trip through mocked providers, receiver copy names the
  right instance, and a filed report lands in local history.

## N6. Accessibility hardening for the scroll surface

- **Why.** The repo's accessibility floor already names this app's
  obligations — axe audits in e2e, keyboard reachability, named controls,
  visible focus — and a scroll-first surface is where those obligations go
  to die quietly: focus that fights the snap, live regions that never
  announce, touch targets sized for a mouse on a good day.
- **What.** The scroll viewport gets a complete accessibility pass: the D3
  keyboard map with visible focus that tracks the snap, aria-live
  announcements for lane changes, notification arrivals, and media state
  changes that do not steal focus, targets at the repo's size floor for
  every gesture-only action's button equivalent, and reduced-motion
  behaviour honoured in the shared component's transitions, including
  auto-advance. Colour states (blur reasons, vote states, unread) never
  encode by colour alone. The existing axe e2e gains scroll-surface and
  detail-view audits so regressions fail the suite in this repo's own
  pattern.
- **Half.** `client` and `shared`.
- **Effort.** `M`.
- **First test.** Keyboard walkthroughs from D3 plus new axe audits on the
  focused scroll surface and detail view, and reduced-motion fixtures
  asserting no auto-advance and no smooth-scroll transitions.
