# M. Media engine

Part of the [Eightball moonshot](../MOONSHOT.md).

A vertical scroller is a media player that occasionally shows text. The
shared component in `apps/vertical-scroll-component` already carries the
hard parts — image and video slides, embed playback for several video
platforms, auto-advance, letterboxing — and this app already classifies
Lemmy posts into image, video, link, and discussion with a media
extraction pass over bodies. Mastodon arrives with a different media
vocabulary (attachments with types, alt text, sensitivity, polls, link
cards) and PieFed with its own thumbnail fields. This theme unifies the
vocabulary inside the app without forking the shared component's contract,
and finishes the user-facing media behaviours: pipelines that fail soft,
audio as a first-class citizen, uploads that respect alt text, and polls
that work where polls exist.

## M1. Media classification v2: one MediaRef model

- **Why.** The current post-media classifier answers one question — what
  kind is this Lemmy post — against a model with url, thumbnail, and
  extracted image lists. Mastodon items carry typed attachments, and a
  unified lane (theme A) cannot render three media dialects through one
  slide component without a shared reference shape.
- **What.** A MediaRef model inside the app: kind (image, video, audio,
  embed, poll, link-card), sources per kind, alt text, sensitivity, focus
  point, duration and dimensions where known, and the originating software
  fields preserved alongside. Each provider maps its wire media into
  MediaRefs in its adapter (Lemmy's post fields and body-extracted images,
  PieFed's thumbnails, Mastodon attachments), and the scroll-item mapper
  projects MediaRefs onto the shared component's existing item shape.
  Classification stays conservative: an unknown kind renders as a link
  card, never as a guessed image. The v1 classifier survives as the Lemmy
  adapter's internals until its tests are ported, not as a parallel truth.
- **Half.** `client`, with projection changes in the shared component only
  where its item shape genuinely lacks a field.
- **Effort.** `L`.
- **First test.** Provider fixture sets map every known media shape to
  MediaRefs field by field, an unknown shape degrades to a link card, and
  the existing post-media smoke assertions pass against the new model.

## M2. Image pipeline

- **Why.** Fediverse images arrive at every size, format, and level of
  proxy-wrapping, and the scroll's first impression is a wall of spinner
  rectangles if the pipeline is naive. The app already strips one image
  proxy; the rest of the pipeline is unwritten.
- **What.** Images load with a two-stage paint: a cheap placeholder colour
  or blurred thumbnail first (from instance-provided previews where they
  exist, dominant colour otherwise), then the full image at a size
  appropriate to the slide, with AVIF and WebP preferred where the instance
  serves them. Proxy-wrapped URLs normalize through the existing
  strip logic at the provider seam, once, so every surface benefits.
  Failed images degrade to a labelled fallback card with the domain and a
  retry, never to a broken-image glyph. Sensitive images follow J6's blur
  decisions at thumbnail size in every surface, notifications included.
  Data-saver (D2) caps preload resolution before it caps anything else.
- **Half.** `client` and `shared`.
- **Effort.** `M`.
- **First test.** Image fixtures across formats and proxy shapes paint
  placeholder-then-image in order, failures render the fallback card, and
  a sensitive image test asserts blur at thumbnail size in a notification
  surface.

## M3. Video pipeline

- **Why.** Direct files, instance uploads, and third-party embeds are three
  different playback problems wearing one slide's clothes. The shared
  component already solves embed playback for the platforms it carries;
  direct-file behaviour (codecs, seeking, captions, stall recovery) is
  where an app-level vertical scroller earns or loses its reputation.
- **What.** Direct video plays through the shared player's session rules
  (D2): muted start, one-at-a-time audio, viewport pause and rewind
  thresholds, and stall detection that reloads once with a visible retry
  state instead of spinning forever. Caption tracks render where the
  instance provides them. HLS plays where a provider exposes it and the
  browser supports it natively; otherwise the item degrades to its poster
  with an open-original action, labelled honestly. Embed providers stay in
  the shared component's registry — YouTube and Redgifs today, peers judged
  by the same no-tracking, consent-shaped rules the registry already
  applies — and this app adds none of its own embed code.
- **Half.** `client` and `shared`.
- **Effort.** `M`.
- **First test.** Direct-file fixtures cover play, stall-retry, captions,
  and HLS-absent degradation in component tests; embed fixtures assert
  the existing providers still resolve through the unified model.

## M4. Audio posts as first-class items

- **Why.** Fediverse audio — podcast posts, voice notes, music shares —
  currently renders as a link or not at all, which makes audio-heavy lanes
  unusable and podcast-discovery (theme L) a dead end.
- **What.** Audio attachments and audio link posts render as playable
  items: play-pause, scrub, playback speed, resume position per item in
  IndexedDB, and a compact waveform or progress treatment that works
  without decoding art the instance did not provide. Audio obeys D2's
  session rules (one audible item at a time, muted-never-autoplay) and
  appears in the listen-aware parts of A6's time estimates at its true
  duration. A media session interrupted by navigation pauses cleanly and
  offers resume at the exact position on return through E6.
- **Half.** `client` and `shared`.
- **Effort.** `M`.
- **First test.** Audio fixtures per provider shape play, scrub, resume
  after navigation, and yield audio focus to any video the reader starts.

## M5. Media upload plumbing

- **Why.** Compose themes F1 and F2 both end at "attach media", and each
  software uploads differently: Lemmy through its image host with its own
  limits, Mastodon through its media API with alt-text and focus metadata,
  PieFed through its alpha equivalent. Alt text skipped at upload is alt
  text never recovered.
- **What.** One upload path per provider behind the composer: file
  selection with type and size validation against the instance's probed
  limits, upload progress with cancel and retry, and an alt-text prompt on
  every image upload that can be skipped only explicitly (the skip is
  recorded on the item where the API allows). Focus-point setting for
  image crops on Mastodon. Uploads happen inside the send attempt, never
  on draft save: drafts hold local files, labelled local, and nothing
  leaves the device while composing. At send, the F5 outbox entry is
  persisted first with its local file references; the upload then runs,
  its remote attachment id is recorded back into that outbox entry, and
  the post follows it — so a failed send retries the post reusing the
  attachment id, not the upload.
- **Half.** `client`.
- **Effort.** `L`.
- **First test.** Mocked upload flows per provider: progress and cancel,
  limit rejection before upload starts, alt-text prompt enforcement, and
  an outbox retry that reuses the attachment id.

## M6. Polls, read and voted

- **Why.** Polls are native Mastodon texture and absent on Lemmy. A unified
  lane must render both truths in one stream: a real, votable poll here, a
  clean absence there, and results that look like results instead of text.
- **What.** Mastodon polls render with options, expiry countdowns, total
  votes, and voted-state where the reader's account has voted, on both the
  card and the detail view. Voting writes through the executing account
  with the F6 confirmation for the once-only nature of a ballot, and
  updates from the response. Expired polls are read-only results with the
  close time stated. Lemmy and PieFed items render no poll chrome at all —
  the absence is structural, from the capability record, not a greyed-out
  fake control. Poll expiry while scrolling refreshes in place where the
  query layer notices the boundary.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Poll fixtures cover open, voted, and expired states;
  a vote round-trips through a mocked provider; and a Lemmy item in the
  same lane provably carries no poll UI.
