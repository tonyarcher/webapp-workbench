# J. Triage and calm

Part of the [Eightball moonshot](../MOONSHOT.md).

A unified fediverse feed is a firehose with better branding. The single-
server app could rely on one instance's moderation and one community's norms
to keep the scroll bearable; the moment lanes merge servers, software
cultures, and languages, noise compounds. Times Up's triage themes — mute
rules with a test drive, snooze, catch-me-up caps, priority inboxes — were
built for exactly this failure mode in a news reader. This theme ports the
discipline to the fediverse with fediverse-specific signals: who posted it,
where it federated from, what the instance's own moderation already did, and
what the reader's servers will and will not let a client filter.

## J1. Keyword and phrase mutes, with a test drive

- **Why.** The fastest way to ruin a merged lane is one topic you cannot
  escape this week. Mastodon servers offer keyword filters; Lemmy does not,
  so a client that only uses server filters leaves half the fediverse
  unmutable.
- **What.** Mute rules over words and phrases with scope: everywhere, per
  lane, per account, per instance, title-or-body on Lemmy items and
  content-or-CW on Mastodon statuses. Each rule ships with a test drive:
  type the phrase, see how many of the last hundred cached items it would
  have hidden, from which servers, before saving. Where the executing
  server supports native filters (Mastodon), the rule mirrors there with
  the server's own semantics stated; where it does not, the rule is
  labelled client-only in the rule list so a reinstall's behaviour is never
  a mystery. Undo is one tap per rule and per hidden batch.
- **Half.** `client` and `db`, plus provider calls for server-supported
  mirrors.
- **Effort.** `L`.
- **First test.** Rule fixtures per scope: test-drive counts are exact
  against a fixture library, a Mastodon mirror round-trips, a Lemmy rule is
  labelled client-only, and undo restores hidden items.

## J2. Structural filters: media, language, and source quality

- **Why.** Some noise is not topical, it is shaped wrong: link-only drive-bys,
  hours of video in a text lane, a language the reader cannot read, a server
  whose federation is currently on fire. Keyword rules cannot express shape.
- **What.** A3 selects a lane's sources; this slice owns the shape
  predicates layered on top. Lane-level structural filters compose with A3: media kind
  (text-only, image, video, link, poll), minimum body length, language
  filters from the content-language tags each software provides (and an
  honest "unknown language" bucket where it does not), and per-instance
  quality signals the APIs actually expose — Lemmy scores, Mastodon's
  instance context — shown as the server's numbers, never blended into a
  client-invented quality score. Every filter shows its effect count before
  applying, in the A3 style, and filters are lane properties, so relaxing
  one lane never disturbs another.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Structural filter fixtures per dimension, including the
  unknown-language bucket and a Lemmy score filter that provably does not
  apply to Mastodon items in the same lane.

## J3. Fuzzy near-duplicate clustering in the scroll

- **Why.** A4 dedupes identical canonical objects. It cannot catch the same
  announcement posted by the same author to three communities, or the spam
  repost with a tracking parameter glued to the URL. Merged lanes surface
  both weekly.
- **What.** A conservative near-duplicate pass over the merged stream:
  normalized URL equality (tracking parameters stripped), same-author
  same-title within a time window, and identical media hashes where the
  provider exposes them. Matches cluster behind a "N similar" chip with the
  resemblance reason stated in plain words; the cluster leader is the
  earliest copy by default, switchable by the reader. Nothing is hidden
  silently — clusters collapse visibly and expand in place. Cross-posting
  to genuinely different communities by a human stays visible as a cluster,
  labelled, because hiding legitimate cross-posts is worse than showing them.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Clustering fixtures: tracking-parameter twins cluster,
  same-title different-author does not, a legit cross-post clusters with
  its reason shown, and expanding a cluster restores every member in order.

## J4. Snooze, hide, and "show less like this"

- **Why.** Triage needs three verbs that are not mute and not block: not now,
  not in this lane, and less of this shape. Readers reach for the nuclear
  options when the middle options do not exist.
- **What.** Thread mute first: mute a single conversation (mirrored to
  Mastodon's conversation-mute endpoint where supported; enforced locally
  over Lemmy comment trees, where a muted thread's new replies stay
  collapsed). Then per-item hide with a duration (until tonight, tomorrow,
  a week),
  stored locally first and mirrored nowhere unless the software has a
  native equivalent the reader opts into. Per-lane hide, so an item can be
  gone from Home and present in its community. "Show less like this" turns
  one item into a proposed structural filter (same author, same community,
  same link domain, same hashtag) that the reader confirms, edits, or
  rejects — a suggestion with a test-drive count from J1's machinery, never
  a silent ranking change. Hidden items surface in a hidden-items list with
  restore controls and expiry times, because a hide you cannot audit is a
  mute you did not mean.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Hide expiry fixtures, per-lane independence, and a
  "less like this" proposal whose test-drive count matches hand-counted
  fixture hits before the reader confirms anything.

## J5. Focus sessions for the fediverse

- **Why.** Times Up's focus sessions turned alerts and queues into bounded
  work with a done screen. The fediverse inbox needs the same contract:
  mentions, then replies, then saved items, then stop — instead of a scroll
  that ends when the reader's thumb gives up.
- **What.** A focus session assembles a bounded queue from, in order: unread
  mentions and replies, follow requests, saved items the reader chose to
  include, and a lane head trimmed to the session budget. The session runs
  with a visible timer and queue position, reuses A6's budget machinery and
  done screen, and ends with an explicit choice: done, snooze the remainder
  to the resume anchor, or carry the remainder into the next session.
  Sessions are per account set: a Mastodon-only session and an everything
  session are different objects. Nothing in a session marks server state
  read except the item-level actions the reader actually takes. J5 is the mixed-source
  workout built on A6's engine; it does not invent a session runner of its own.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Session assembly fixtures: source ordering is exact,
  budget trimming counts reconcile, ending-with-remainder parks the anchor
  where the next session resumes, and a session writes no markers by itself.

## J6. Sensitive-content handling, second edition

- **Why.** The app already has an NSFW filter with Include, Exclude, and
  Only, and it applies one server's flag with one global switch. Merged
  lanes bring Mastodon sensitive flags, CW text, per-instance defaults, and
  thumbnails that leak into notifications before the reader's preference
  ever gets a vote.
- **What.** One sensitivity model over three different flag systems: Lemmy
  NSFW, Mastodon sensitive-plus-CW, PieFed equivalents, plus the reader's
  per-surface blur levels from E5. Include, Exclude, and Only survive as
  lane filters over the merged model. Thumbnails follow the same decision
  as full media everywhere — list, scroll peek, notifications, and digests
  included — so a blurred item is blurred in the badge preview too. The
  winning input (media flag, instance default, reader preference) is
  inspectable on the item, because "why is this blurred" and "why is this
  not" are both questions readers ask at the worst moment.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** A sensitivity matrix across software, flags, and
  preferences pins the rendered state and the stated reason in every cell,
  including the notification-surface cells.

## J7. Coverage quotas and topic caps

- **Why.** Horizon caps total digest length and per-category or per-profile
  quotas so one noisy topic does not crowd out the rest. Sloup's source mix
  (Mastodon-heavy, small Times Up, modest Lemmy/PieFed) prevents one software
  from taking over, but nothing yet stops one story, hashtag, or loud thread
  from filling every remaining slot.
- **What.** A bounded hand budget: a maximum item count, a per-profile or
  per-topic quota, and a repeated-coverage cap that collapses near-duplicate
  reporting of the same event into one slot with an "also covered by" chip.
  Quotas run after profile scoring and before enrichment; they never merge
  canonical identities (A4 stays the identity rule) and never silently drop
  muted or low-scoring items without showing why. The reader can inspect the
  quota decision on any card.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Fixtures with a 10-post thread on one topic plus unrelated
  items assert the topic cap, exact quota counts, the also-covered chip, and
  an inspectable reason on a capped card.
