# T. Documentation, help, and dogfood

Part of the [Eightball moonshot](../MOONSHOT.md).

Times Up ended its moonshot with a documentation theme because every
earlier theme silently depended on readers understanding the app. That debt
is interest-bearing here: two software families, three login models, and
a scope of features that will outgrow any single explanation. This theme
is the contract that the app teaches itself — help that ships with the
features it describes, fixtures that keep providers honest, release notes
a reader can find, and a moonshot maintenance rule so this document stays
a map instead of becoming a museum.

## T1. In-app help and shortcuts, per surface

- **Why.** Help that lives in a wiki the reader must leave the app to find
  does not exist at the moment of confusion. A `?` key (Q2) that opens the
  current surface's help is worth more than a manual.
- **What.** Each surface carries a short, task-shaped help sheet: what this
  screen is, the three things readers do here, the keyboard and gesture
  map that applies, and the software-specific caveats for the current
  account's software (why Mastodon has no downvote here, why this Lemmy
  button is disabled). Help content is bundled with the app it describes —
  versioned with features, not fetched — and searchable across surfaces
  from the palette (Q1). Sheets link sideways to the owning settings
  instead of restating values that will drift.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Help-sheet fixtures per surface render with the current
  software's caveats substituted correctly, palette search finds sheets by
  task words, and a sheet never states a setting value it should link to.

## T2. Onboarding documentation: choosing a server, signing in twice

- **Why.** First contact with this app asks a new reader to understand
  instances, software families, and two different login models before they
  have seen a single post. That is the moment fediverse clients lose
  people, and documentation is the fix that precedes every code fix.
- **What.** A short guided document, reachable from onboarding (R1),
  settings, and every sign-in surface: how choosing a server differs from
  choosing a website, what each software's account means, why Lemmy asks a
  password and Mastodon opens a browser approval, what stays on the old
  server if you move (S6), and how to add the second account you will
  eventually want. Written once in consequence language, reviewed against
  B3 and C2 whenever those flows change, and linked — not copied — from
  the surfaces that need a paragraph of it.
- **Half.** `client`.
- **Effort.** `S`.
- **First test.** The document's claims are checked against the flows by
  review fixture: every named control exists in its surface's DOM tests,
  and the two login flows render their described steps.

## T3. Dogfood fixtures: providers pinned to recorded shapes

- **Why.** Every provider in this app talks to servers it does not control,
  at versions it cannot enumerate. The repo's smoke-test pattern — pure
  mappers exercised against shaped fixtures — is the only honest defence,
  and it only works if the fixture library covers the wild shapes: old
  Lemmy versions, PieFed alpha drift, Mastodon forks, hostile payloads.
- **What.** A maintained fixture library per provider and generation
  (C6, B7), sanitized and credential-free: recorded-shape payloads for
  timelines, threads, accounts, notifications, and errors, plus the
  hostile set from E2 and N1. Fixtures carry provenance comments (software,
  version, captured shape class) and are added whenever a real instance
  surprises a mapper — the surprise is the tuition, the fixture is the
  receipt. The library runs in the existing smoke entry points
  (`scripts/smoke*.ts` per provider, as today) and in the DOM suites for
  rendering shapes. A mapper change that alters output on a fixture must
  argue why in the change, not regenerate silently.
- **Half.** `client` and `shared`.
- **Effort.** `M`.
- **First test.** Library completeness test: every provider method has at
  least one happy-path and one error-path fixture, and the library runs
  green in the workspace test entry point as written.

## T4. Release notes in the app

- **Why.** The app already stamps a build badge into the page corner; a
  reader who notices it deserves to know what changed without a changelog
  hunt. Fediverse readers update PWA installs silently for weeks — the
  service worker decides — so in-app notes are the only channel that
  reliably arrives.
- **What.** A "what's new" surface fed by bundled, versioned notes shipped
  with each build: features a reader can see, provider changes that alter
  behaviour (a Lemmy v4 instance now supported, a PieFed endpoint that
  stopped answering), and deprecations with their replacements. The
  surface shows the running build number beside the notes' build, marks
  notes newer than the running build as pending, and never fetches release
  content from a third party at runtime. Entries are written for readers
  of the app, in the same no-generated-prose honesty as the rest of this
  moonshot.
- **Half.** `client`.
- **Effort.** `S`.
- **First test.** Notes fixtures render per build state (current, pending,
  unseen), the build badge and notes agree on the running version, and no
  runtime fetch occurs in the surface's tests.

## T5. Moonshot maintenance: the index stays true

- **Why.** Times Up's moonshot died once — productively, into GitHub issues
  with a stub index pointing at them. This moonshot is designed to live as
  documents plus issues from the start, which only works if somebody owns
  keeping the two in sync: shipped items marked, superseded items closed,
  sequencing updated when reality moves.
- **What.** Maintenance rules, stated here so they are not re-derived:
  an item ships by closing its issue with the commit linked and striking
  or footnoting its section in the theme file; partial features link the
  remaining-work issue the way Times Up's FEATURES does; the index file
  records shipped-theme summaries and links the open-issue containers by
  label query, never by a hand-counted status list that rots. Sequencing
  and non-goals sections are edited when a decision changes, with the
  decision recorded in the section, not in a chat log. A quarterly pass —
  doc-rot guard already covers the repo's AGENTS and README claims; this
  pass covers the moonshot's own: every backticked path in these files
  exists or is labelled as a proposed name.
- **Half.** `client` (documents).
- **Effort.** `S`.
- **First test.** A maintenance smoke check lists any theme file whose items
  lack a shipped/open marker state agreed with the index, and the index's
  label-query links resolve — run with the repo's script tests.
