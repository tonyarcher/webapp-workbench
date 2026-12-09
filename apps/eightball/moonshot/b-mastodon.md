# B. Mastodon compatibility

Part of the [Eightball moonshot](../MOONSHOT.md).

Lemmy and PieFed speak a family of APIs this app already handles with two
providers behind one domain model. Mastodon is the second great fediverse
software family, and it speaks a different REST API: OAuth instead of password
login, max_id cursors instead of page numbers, statuses instead of posts,
accounts instead of users, boosts and favourites instead of upvotes and
downvotes. Compatibility means a real provider at the same seam as the Lemmy
and PieFed providers — `src/services/lemmy.ts` and `src/services/piefed.ts`
today, a Mastodon provider beside them tomorrow — mapping wire shapes into the
shared item model from theme S, with capability gaps reported as gaps. It does
not mean pretending a status is a post with the serial numbers filed off. Where
the models disagree, theme S says so out loud and the UI shows the difference.

## B1. Instance probing and capability detection

- **Why.** The app already probes a host to learn whether it runs Lemmy or
  PieFed, and a wrong guess today ends in a 404 hint. Adding Mastodon by
  guessing harder would make every unknown server a small mystery. The probe
  has to become a capability record the rest of the app can trust.
- **What.** Probing tries, in order: the existing Lemmy and PieFed site
  endpoints; then the well-known nodeinfo document; then the Mastodon
  instance API. The result is a per-host capability record persisted with the
  saved server: software name and version, streaming URL where published,
  registration and approval requirements, media and poll limits, character
  limits, and which optional endpoint groups answered. The current
  three-value software union grows to include Mastodon and stays honest about
  unknown. A host that answers nothing recognizable gets an explicit
  unsupported card naming what was tried. Probes to a host the reader has not
  added yet send no credentials, ever.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Probe-order smoke tests with a mock fetch: a Lemmy host, a
  PieFed host, a Mastodon host, a nodeinfo-only host, and a host that fails
  everything each land on the right record, and the record round-trips
  through the servers store.

## B2. Mastodon read provider

- **Why.** Nothing else in this theme exists until timelines can be read.
  This is the foundational slice: home, local, and federated status streams
  mapped into the shared item model with boosts unwrapped and attribution
  kept.
- **What.** A new provider beside the existing Lemmy and PieFed providers
  fetches Mastodon home, public-local, and public-federated timelines plus
  list timelines, using max_id cursors behind the same infinite-query seam
  the scroll feed already consumes. Status mapping preserves what the scroll
  needs and what honesty requires: boosted statuses unwrap to the original
  with the booster named, media attachments become media references with alt
  text and sensitivity flags, polls and link cards ride along, visibility is
  kept, and the author address is the full acct with host. HTML content is
  carried as the provider's raw field for the detail renderer in theme E;
  the scroll card uses a plain-text projection. Errors name the instance and
  endpoint, in the voice of the existing API errors.
- **Half.** `client`.
- **Effort.** `L`.
- **First test.** A Mastodon API smoke script in the pattern of the existing
  Lemmy and PieFed smokes: recorded-shaped fixtures for plain, boosted,
  media, poll, and sensitive statuses map to the shared model field by field,
  and cursor paging walks three pages without repeating an item.

## B3. Mastodon OAuth login

- **Why.** Lemmy login is a password POST that returns a JWT. Mastodon has no
  password login for third-party clients: the app registers itself, the user
  approves it in the browser, and the app receives a scoped access token.
  Bolting the Lemmy flow onto Mastodon would either store passwords — never —
  or fail on every real instance.
- **What.** Per instance: register an application once, store its client id
  and secret in the auth store beside the existing per-instance sessions, and
  cache the registration so instance two does not re-register instance one.
  Sign-in opens the instance authorize URL with read, write, follow, and
  push scopes (push is included because H4's Web Push subscription needs
  it; a token minted without it can never subscribe) and the app's
  callback route, exchanges the code for a token, and
  verifies the account with the credentials endpoint so the stored session
  knows its acct. Logout revokes the token where the instance supports it
  and always deletes the local copy. Registration-created-but-unapproved and
  denied-code paths get their own copy; an expired or revoked token surfaces
  as a re-auth prompt on the affected account, never as silent anonymous
  writes. No password field exists anywhere in this flow.
- **Half.** `client` and `db`.
- **Effort.** `L`.
- **First test.** A mocked-fetch OAuth sequence test: app registration, token
  exchange, and credential verification land in the right stores in order;
  denial and expiry paths leave no session behind; and no token value appears
  in any settings export or log-shaped output the test captures.

## B4. Rich status rendering in list and scroll

- **Why.** A status is not a post with a shorter name. Mentions, hashtags,
  custom emoji, content warnings, edit markers, and sensitive media are the
  texture of Mastodon reading, and flattening them to plain paragraphs would
  make every Mastodon lane feel broken.
- **What.** Scroll and list cards render mentions and hashtags as navigation
  chips to the profile and tag lanes from themes G and I. Custom emoji render
  as images with the shortcode as alt text. A content warning collapses the
  status body behind its warning line, with the instance sensitive flag
  applying the same blur discipline NSFW items already get. The edited-at
  marker and visibility label appear in the meta line. Link cards render from
  the status card field through the existing safe-URL rule. Polls render
  read-only here; voting belongs to theme M.
- **Half.** `client` and `shared`. Emoji, chip, and warning rendering that
  the shared scroll component can own goes there; Mastodon-specific fields
  stay in the app.
- **Effort.** `M`.
- **First test.** Card fixtures for a CW status, a sensitive-media status, a
  mention-heavy status, and an edited status; the accessibility audit covers
  the new chips, since an icon-only chip with no name is a silent failure.

## B5. Mastodon account, tag, and trending read APIs

- **Why.** Themes G, H, and I all stand on provider methods that do not exist
  yet: an account's own statuses, tag timelines, and the trending endpoints
  Mastodon instances publish. Building them inside each feature would mean
  three inconsistent partial implementations.
- **What.** The provider gains account statuses (with pinned-first ordering
  the API provides), account lookup by acct, tag timeline reads, and trending
  tags, links, and accounts, each behind the same timeout and error treatment
  as the Lemmy provider. Partial availability is recorded per instance in
  the capability record from B1: an instance without trending endpoints
  disables its trending source with the reason named, instead of every
  caller inventing its own fallback. Account lookup returns the canonical
  acct and instance so theme S identity resolution has one implementation to
  call.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Provider smoke tests for account statuses paging, tag
  timeline paging, and each trending endpoint, plus a capability test showing
  a 404 trending endpoint disables only that source.

## B6. Mastodon notifications and read markers

- **Why.** Mentions are where fediverse conversation actually happens, and
  notifications are the only door to them on Mastodon. Without the provider
  methods, theme H has nothing to merge.
- **What.** The provider fetches the notifications timeline with its type
  vocabulary — mention, boost, favourite, follow, follow request, poll,
  status update, and the rest — preserving the linked status or account for
  each, and reads and writes the notifications read marker through the
  markers API. Unread counting uses the marker, never a locally invented
  flag. Notification paging uses the same max_id discipline as timelines.
  Theme H decides grouping and presentation; this slice is the faithful wire
  reader and nothing more.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Fixtures for every notification type map without dropping
  fields the inbox needs, marker read and write round-trip against a mock
  fetch, and paging never repeats a notification across pages.

## B7. Mastodon-API-compatible servers, without name checks

- **Why.** "Mastodon compatible" in the wild means Mastodon itself and a
  family of servers speaking overlapping subsets of its API, plus forks with
  their own extras. A client that branches on the software name string will
  be wrong about most of them most of the time.
- **What.** Capability comes from probes and endpoint answers, never from
  matching a software name. Fork-specific extras are ignored when present
  and never required. An endpoint group that 404s or 501s on a given instance
  disables exactly the features that need it, with the lane or button naming
  the reason. Servers whose API is a different family entirely (a Misskey
  shaped one, say) are detected as such and offered the honest unsupported
  card from B1; a future provider theme can adopt them deliberately instead
  of accidentally.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** A capability-matrix fixture set: one strict-Mastodon shape,
  one minimal shape missing lists and trending, one fork shape with extra
  fields, and one different-family shape. Each produces the right enabled set
  and the unsupported card where required.
