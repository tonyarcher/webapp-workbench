# L. Discovery

Part of the [Eightball moonshot](../MOONSHOT.md).

The app's world today is the instance you typed and the bundled popular
list behind it. Discovery in a fediverse client has three jobs: helping a
new reader pick a first server without a research project, helping an
established reader find the next community or person across servers they do
not yet live on, and doing both without quietly steering everyone to the
three biggest instances. This theme keeps the existing popular-servers
picker and live Lemmy registry as its foundation and extends the same
provenance-first pattern to Mastodon instances, cross-server seeds, and
trending — always labelled with where the data came from and when it was
fetched, because a directory is a claim, not a fact.

## L1. Instance picker, software-aware, probe before add

- **Why.** The popular picker lists hosts with names and an NSFW flag. It
  cannot say what software a host runs, whether signup is open, or whether
  the host is alive — so adding a server is a leap of faith that usually
  ends in the unsupported card from B1.
- **What.** The picker becomes software-aware: Lemmy, PieFed, and Mastodon
  sections with language, signup-open, and approval-required signals where
  the directory source provides them, each candidate probe-checked (B1)
  before it can be added. A failed probe disables the add with the probe's
  own failure named. Adding any server confirms its rules surface (C5)
  before sign-in is offered. The custom-host field accepts the ways people
  actually paste hosts — with scheme, trailing slash, or as a profile's
  domain — through the existing normalizer, extended to Mastodon hosts.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Picker fixtures per software section, probe-gated adds
  (pass, fail, wrong-family), and paste-shape normalization cases reusing
  the existing instance URL tests.

## L2. Live registries with provenance and staleness

- **Why.** The bundled popular list plus the live Lemmy CSV merger is the
  best discovery data the app has, and it is also invisible: the reader
  cannot tell a live-fetched entry from a bundled one, or a week-old cache
  from a fresh answer.
- **What.** Every directory source gets a declared provenance inside the
  app: bundled snapshot (with its in-app version), live registry fetch
  (with fetched-at time and source name), or manual entry. Mastodon joins
  through a keyless, CORS-reachable instances source where one exists, with
  the bundled list as its fallback the way PieFed's bundled list is today —
  and where no honest keyless source exists, the bundled list is labelled
  as the only source rather than dressed up as live. Staleness badges show
  on sections older than their source's declared TTL. The registry cache
  keeps the existing 24-hour discipline with per-source TTLs.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Merge fixtures across bundled and live sources assert
  provenance retention, TTL expiry per source, and the labelled fallback
  when the live fetch fails.

## L3. Topic starter packs

- **Why.** "Find interesting people" is useless advice; "here are twelve
  accounts, four communities, and three hashtags about urban transit,
  review before following" is a feature. Times Up's interest import proved
  the review-first shape for loose follows; discovery is the same shape
  pointed outward.
- **What.** Starter packs are curated or reader-assembled bundles of
  accounts, communities, and hashtags across servers, presented in the K3
  review grid before anything executes: resolving each entry against the
  executing account's servers, showing home instance per entry, and
  classifying already-following, new, and unresolvable. Accepting a pack
  creates the follows and offers a lane pre-built from the pack's sources.
  Packs ship as data files the reader can replace, not as hard-coded
  editorial choices frozen in the bundle.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Pack fixtures resolve per entry with exact
  classification counts, an accepted pack's lane contains its sources'
  items, and a pack file with a malformed entry fails review gracefully.

## L4. More like this, across servers

- **Why.** The best discovery seed is the thing you are already reading. But
  "like this post" that only searches the current server misses the
  conversation's other half, which is usually federated somewhere else.
- **What.** From any item, profile, community, or tag, a "more like this"
  action seeds a discovery search: same author on other servers by acct
  resolution, same community's remote copies and sibling communities,
  accounts in the same tag conversations, and instances where the seed
  object is also present. Results render through I1's sectioned surface
  with per-server provenance. Seeds are explicit — the reader tapped, the
  app searched — and no seed expansion runs in the background or uploads
  reading history anywhere.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Seed fixtures per object kind: author, community, and tag
  seeds each return the documented other-server results with provenance,
  and a seed with no other-server presence says so in one line.

## L5. Trending across connected servers

- **Why.** Per-instance trending (I3) answers "what is hot here". Readers
  with three servers actually ask "what is happening today" and deserve one
  surface — with the per-server rankings still visible underneath, because
  merged trending without attribution is how brigades and bots set the
  agenda unlabelled.
- **What.** A merged trending view combines B5's per-instance trending tags,
  links, and accounts into time-decayed sections: items trending on multiple
  connected servers surface with every ranking instance named and each
  instance's own order preserved in the expansion. Bot-heavy and
  single-instance spikes are labelled as such by construction (one server,
  one window), not by a moderation judgement the client invents. Trending
  is a lane source like any other, so it can join A3 filters and J1 mutes
  instead of being a firehose bypass around them.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Merged trending fixtures: multi-server items rank with
  attribution intact, single-server spikes are labelled, and a trending
  lane obeys the reader's mutes.

## L6. Instance health in the picker

- **Why.** A directory entry is a rumour. Dead instances, instances that
  federate with nobody, and instances whose upload limits make them a poor
  home are all discoverable harm at signup time and invisible pain later.
- **What.** Before add, L1's probe records the signals the instance itself
  publishes: software and version, nodeinfo metadata where present,
  registration and post limits from B1's capability record, and a live
  response time from the probe itself. The picker shows these as
  probe-observed facts with the probe time attached — never as directory
  claims reprinted as truth. Instances that fail the probe stay listed,
  greyed, with the failure named, because a temporarily down good instance
  should not vanish from the directory.
- **Half.** `client`.
- **Effort.** `S`.
- **First test.** Probe-result fixtures render each health signal with its
  observation time, a down instance renders greyed-not-gone, and no picker
  row shows a capability the probe did not observe.
