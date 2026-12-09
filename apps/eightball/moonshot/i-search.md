# I. Search and retrieval

Part of the [Eightball moonshot](../MOONSHOT.md).

Today the app can search exactly one thing: community names on the current
instance, with a 400 millisecond debounce and a prayer. The fediverse is
searchable in at least four different ways — full-text status search on
Mastodon instances that enable it, Lemmy's search endpoint, acct and URL
resolution everywhere, and trending surfaces that approximate "what is
everyone saying" — and this theme assembles them into one search surface
that reports partial failure honestly instead of pretending a one-server
result set is the network's answer.

## I1. Global search across connected accounts

- **Why.** "Did someone post about the transit strike" has a different
  answer per server, per account, and per software's index, and today the
  reader must ask each server separately and mentally merge the answers.
- **What.** One search surface queries every connected account's server in
  parallel and presents sections per software family: statuses and posts,
  people, communities and groups, hashtags. Each section names its servers;
  a server that errors, times out, or has search disabled shows its own
  failure line inside its section while the rest of the results stand. A
  per-server toggle narrows the blast radius for slow instances. Results
  open in theme E's detail view with provenance intact, and identical
  canonical objects from two servers collapse under A4's rules with copies
  listed.
- **Half.** `client`.
- **Effort.** `L`.
- **First test.** Multi-server search fixtures: one server down, one with
  search disabled, one returning duplicates — sections render independently,
  failures are labelled, and no section waits on the slowest server to
  appear.

## I2. Resolve-anything bar

- **Why.** Fediverse links arrive as a zoo: `!community@instance`,
  `@user@host`, hashtag URLs, ActivityPub ids, Lemmy ap_ids, profile URLs
  from a dozen other clients. A reader pasting any of them into this app
  today gets a search box that understands none of them.
- **What.** A single resolve field accepts handles, community addresses,
  hashtags, web URLs, and canonical ids, classifying the input before any
  network call: syntactic handle, syntactic URL, bare hashtag. Resolution
  asks the active account's server first (its search and lookup endpoints),
  then each other connected server, and opens the object in the detail,
  profile, group, or tag surface that matches. Ambiguity — a handle that
  exists on two servers as two different accounts — renders a chooser with
  home instances shown. Unresolvable input says what was tried, in order,
  so the failure is debuggable instead of oracular.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Resolver fixtures for each input shape, including the
  two-servers-same-handle ambiguity and the totally unresolvable string:
  classification, chooser, and failure copy all asserted.

## I3. Hashtags and trending lanes

- **Why.** Hashtags are the fediverse's ad-hoc channels and trending is its
  front page, and neither exists in the app today — not as destinations a
  reader can open, scroll, and save.
- **What.** Tag pages are lanes: a hashtag opens a scrollable timeline from
  the current server, addable as an A3 lane source with name and filters.
  Trending surfaces from B5 render per server first — tags, links, and
  accounts with the instance's own ranking labelled as the instance's —
  before any merged trending view in theme L attempts a cross-server
  picture. Tag follower state on Mastodon (follow a hashtag) shows where
  the API supports it, through its executing account. A tag spelled with
  case or unicode variants resolves through the tagging server's own
  canonicalization rather than client string matching.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Tag lane fixtures page correctly, a followable tag shows
  its follow state, and trending sections attribute each item to its
  ranking instance.

## I4. Operator search, compiled per provider

- **Why.** Free-text search finds words. Readers actually want constraints:
  from this person, with media, in this language, since Tuesday, on this
  server, not NSFW. Times Up's operator search proved the pattern; the
  fediverse version must compile honestly across APIs that support
  different subsets.
- **What.** An operator syntax over the I1 surface: `from:`, `has:media`,
  `has:poll`, `lang:`, `before:`/`after:`, `instance:`, `software:`,
  `nsfw:`, `is:reply`, `is:boost`. Each provider compiles the operators it
  can honour server-side and applies the rest as client filters over the
  fetched window, with the search header listing which operators were
  server-applied, client-applied, or unsupported per section — never
  silently dropped. Malformed operators are marked in place while the rest
  of the query still runs. Saved queries remember the exact syntax string.
- **Half.** `client`.
- **Effort.** `L`.
- **First test.** Compiler fixtures per provider: every operator's routing
  (server, client, unsupported) is pinned, malformed input degrades in
  place, and a query run against a fixture set returns exact counts per
  routing class.

## I5. Saved searches as lanes

- **Why.** A search you run daily is a lane you have not created yet. The
  gap between "find" and "follow" is where saved searches die in most
  clients.
- **What.** Any I1 or I4 result set saves as a named lane with its query
  string, source account set, and freshness rule: run on open, run
  throttled in background where the browser allows, or manual only. Saved
  lanes appear in the lane picker beside A3 lanes with their last-run time
  and result count, and unread-since-last-run counts where the provider's
  cursor discipline allows them honestly. Renaming, duplicating, and
  deleting saved searches never touches server state, because there is none:
  saved searches are local objects over remote queries, labelled as such.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Saved-search round-trips preserve query, sources, and
  freshness rule; a saved lane in the merger behaves like any A1 source;
  and counts after a re-run reconcile with a direct search.

## I6. Local archive search over everything read

- **Why.** The app caches posts, threads, and notifications in IndexedDB
  and then never lets the reader find anything in them. Offline, a flaky
  instance, or a deleted original is exactly when local search matters —
  and exactly when remote search is unavailable.
- **What.** A local search over the IndexedDB archive: items read, scrolled
  past, saved, or notified, indexed by title, body text, author, community
  or tag, and instance, with the same I4 operators where they make sense
  locally. Every hit is badged as a cached copy with its fetch time and
  source instance, and opens in E1 with a "cached copy" banner when the
  original cannot be reached. The archive has a visible size and a manual
  trim control; local search never uploads query text anywhere, and its
  index lives inside the same databases the caches already use, keyed to
  the same eviction rules.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Archive fixtures across two instances: operator queries
  return exact hit sets with correct provenance badges, a trimmed entry
  stops matching, and an offline detail open renders the cached banner.
