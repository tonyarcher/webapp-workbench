# E. Read better

Part of the [Eightball moonshot](../MOONSHOT.md).

The scroll is for encounter. Reading — the thread, the long post, the second
look at the video — happens in detail views, and today the app has none:
tapping a post's community navigates, tapping anything else does not. This
theme builds one detail surface that serves every software without flattening
their differences, renders untrusted bodies safely whatever markup they
arrive in, and keeps reading preferences attached to the reader instead of
the server they happen to be visiting.

## E1. One detail view for every object

- **Why.** A post, a status, and a comment thread are different objects with
  the same reading shape: content, author, thread, actions, provenance.
  Building one detail page per software would triple the work and halve the
  consistency, and the scroll needs a single place to peek into.
- **What.** One routed detail view renders any fediverse object the app can
  name: Lemmy or PieFed post with its comment tree from C1, Mastodon status
  with its conversation context, and — from the same view — the account and
  community surfaces of theme G. Arrival keeps provenance: the instance and
  account the object was loaded through are in the header, with an
  open-original link to its canonical home. The view is reachable from
  scroll peek, list card, notification, and search result, and returns focus
  and scroll position to whichever surface opened it. Hash routes address
  every object, so a detail link survives a reload and can be shared.
- **Half.** `client`.
- **Effort.** `L`.
- **First test.** DOM tests open the detail view from each entry surface for
  one object per software and assert content, provenance, and focus return;
  a reload on a detail hash route restores the same object.

## E2. Long text, warnings, and safe rendering

- **Why.** Fediverse bodies arrive as markdown from Lemmy and HTML from
  Mastodon, both of them untrusted, both of them carrying links, quotes,
  spoilers, and the occasional hostile payload. Rendering them raw is a
  security hole; rendering them as flat plain text is a reading regression.
- **What.** One sanitized renderer handles both dialects: markdown for
  Lemmy-family bodies, sanitized HTML for Mastodon statuses, with paragraphs,
  quotes, lists, code, and links preserved and every href and src through the
  existing safe-URL rule. Content warnings and spoiler markers collapse the
  body behind their label with an explicit reveal. Long bodies fold with a
  fade-free expand that keeps the reader's place. Custom emoji render as
  sized images with shortcode alt text. Linkification never invents targets:
  a mention or hashtag becomes navigation only when the target resolves,
  otherwise it stays text. The security policy behind this renderer
  (allow-list, scheme stripping, hostile library) is N1's; E2 owns how the
  sanitized result reads.
- **Half.** `client` and `shared`, where the renderer belongs with the
  shared component's embed and media utilities if a second consumer needs it.
- **Effort.** `L`.
- **First test.** Hostile fixtures — script tags, javascript: links,
  event-handler attributes, nested quotes, unclosed CW markers — render inert
  in DOM tests, and benign fixtures keep their structure and links.

## E3. Media detail: gallery, player, sensitivity

- **Why.** The scroll shows media at thumb speed. Reading it properly means
  a gallery that pages, a player with scrubbing and captions, and sensitivity
  states that mean the same thing on every server.
- **What.** Media detail opens the full attachment set: image galleries with
  swipe and keyboard paging, zoom-to-fill with pan, and original-size loads
  on demand instead of by default. Video gets real controls — scrub, pause,
  mute memory from D2, captions where the instance serves them — without
  leaving the app. Sensitive and NSFW media share one blur language driven
  by three inputs in priority order: the media's own flags, the instance
  defaults, and the reader's blur preference from E5. A blurred item always
  says why it is blurred and what one tap reveals. Alt text is one tap away
  everywhere media renders, including notifications.
- **Half.** `client` and `shared`.
- **Effort.** `M`.
- **First test.** Gallery and player DOM tests across image, video, and
  mixed attachment sets; sensitivity matrix tests cover every flag
  combination and assert the blur reason shown matches the winning input.

## E4. Link cards and embed parity

- **Why.** A bare URL is half a post. Link cards and embeds are how the
  fediverse quotes the wider web, and the two software families disagree
  about who builds the card: Mastodon attaches one, Lemmy makes the reader's
  client fetch and build it.
- **What.** Mastodon link cards render from the status card field. Lemmy and
  PieFed link posts build the same card shape from fetched metadata, through
  the safe-URL rule and a strict size and type cap, cached in IndexedDB with
  a TTL so a lane does not refetch the same page forty times. Embeds stay
  with the shared component's provider registry — video platforms it already
  supports today travel with the card. A card that fails to build degrades
  to the plain link with its domain shown; a card never blocks the item
  around it, and never fetches on the list path beyond the metadata read.
- **Half.** `client` and `shared`.
- **Effort.** `M`.
- **First test.** Card fixtures for a Mastodon card, a Lemmy link post, a
  blocked fetch, and a non-HTML response: each renders the right shape, the
  cache prevents a second fetch, and no card fetch carries credentials.

## E5. Reading preferences per surface

- **Why.** Text size, density, autoplay, and blur choices are currently one
  global settings blob (when they exist at all). A reader who wants video
  lanes loud and text lanes quiet should not have to choose one personality
  for the whole fediverse.
- **What.** Reading preferences split into surface-scoped groups: scroll,
  detail, and list each carry text size, density, media autoplay, sensitive
  blur level, and stat visibility, with sane defaults inherited from one
  master set the reader can still edit in one place. Preferences persist in
  the settings store through the existing single-transaction read-modify-
  write, and key changes re-render without a reload or a lost scroll
  position. Per-community and per-account overrides (a community whose
  images are always sensitive to this reader) layer over the surface
  defaults and say where they came from when asked.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Settings smoke tests pin the inheritance order — override,
  surface, master, default — and a DOM test changes text size mid-scroll
  and asserts position and active item survive.

## E6. Context jumps and originals

- **Why.** Fediverse reading is referential: a reply to a reply, a quote of a
  post that lives on another server, a screenshot of a status. Dead links and
  "open original" buttons that leave the app strand the reader exactly at
  the interesting moment.
- **What.** Detail views expose context jumps in both directions: jump to
  the parent status or root post of a thread, jump to a quoted object when
  the software carries the quote, and jump to the canonical original on its
  home instance in a new tab with the safe-URL treatment and
  rel=noopener noreferrer. Copy-canonical-link actions put the ActivityPub
  id or web URL on the clipboard in the flavour the reader picks, and say
  which one was copied. Jumps that need a resolve step (theme S) happen in
  place with a loading state; a jump that cannot resolve says why instead
  of navigating nowhere.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Fixture threads with parents, quotes, and a remote-only
  quoted object: each jump lands on the right object, the unresolvable jump
  explains itself, and copied-link values match the chosen flavour exactly.
