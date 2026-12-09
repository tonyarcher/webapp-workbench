# H. Notifications and inbox

Part of the [Eightball moonshot](../MOONSHOT.md).

Notifications are where fediverse conversation knocks, and each software
answers the door differently: Mastodon has a real notifications timeline with
read markers; Lemmy has unread replies and mentions endpoints and no unified
inbox; PieFed has its own partial equivalents. This theme builds one inbox
over those uneven surfaces without inventing semantics none of them have —
grouping where grouping is honest, read state from server markers where
servers keep them, local read state labelled local where they do not — and
keeps the whole thing calm: bounded, filterable, and finished-able instead
of an infinite red badge.

## H1. Unified notifications inbox

- **Why.** A mention on Mastodon, a reply on Lemmy, and a follow request
  should not require three apps or three tabs of the same app. The inbox is
  the fediverse's front door; today this app has no door at all.
- **What.** One inbox lane merges, per connected account: Mastodon
  notifications with their full type vocabulary from B6; Lemmy unread
  replies, mentions, and private-message signals through the user endpoints
  the API exposes; PieFed's equivalents where its capability record supports
  them. Every entry carries its executing account, its software, and its
  instance, and opens its linked object in theme E with thread context.
  Sources without a notifications surface are absent from the merge with
  their absence explained in the inbox header, never silently missing.
  Source failures degrade per account; one dead instance never empties the
  inbox.
- **Half.** `client`.
- **Effort.** `L`.
- **First test.** Inbox merger fixtures across one Mastodon and one Lemmy
  account: ordering, per-account failure isolation, and the absent-surface
  explanation all asserted.

## H2. Notification filters and grouping

- **Why.** Popular accounts drown in boost and favourite notifications, and
  an unfiltered inbox trains readers to ignore the mentions buried inside
  it — the one type that is actually addressed to them.
- **What.** Type filters (mentions, replies, follows, boosts, favourites,
  polls, moderations) persist per account and can be saved as inbox views.
  Boosts and favourites group by their target status with a count and an
  expandable actor list, the grouping every mature Mastodon client converged
  on. A "only people I follow" policy filter rides on top, labelled as a
  local view filter rather than a server setting, so the server's own
  notification policy remains reachable and untouched. Filtered-out counts
  are always shown, so hiding is a choice with a receipt, not a disappearance.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Grouping fixtures collapse fifty boosts into one entry with
  fifty actors, each type filter narrows independently, and hidden counts
  reconcile against the unfiltered total.

## H3. Mark-read discipline and unread truth

- **Why.** Fake unread counts are worse than none: a badge that lies trains
  readers to distrust every number in the app, and a mark-read that only
  exists locally makes a second device shout about old news.
- **What.** Read state comes from the server wherever the software keeps it:
  Mastodon's notifications marker, Lemmy's read endpoints for replies and
  mentions. Seen-while-scrolling in the inbox, thread opening, and actual
  mark-read are three distinct states with three distinct visuals, and only
  the third moves a marker. Per-account unread counts aggregate into the
  shell badge with a per-account breakdown one tap away. Marking a thread
  read from its detail view marks its notifications read where the linked
  ids allow, and says when it could not. Local-only read state, where a
  software offers nothing better, is labelled local in the settings surface
  that describes it.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Marker fixtures: opening a notification does not move the
  Mastodon marker, explicit mark-read does, a Lemmy account's unread count
  survives a cache clear by re-reading the server, and per-account badges
  sum to the shell badge.

## H4. Push, badging, and quiet hours

- **Why.** A notifications inbox that only exists while the tab is open
  misses the mentions that matter most. Mastodon instances offer Web Push
  subscriptions; browsers offer app badges and notification permission; the
  honest combination of the three is a product feature, not three accidents.
- **What.** Per-account Web Push subscription through the Mastodon push API
  where the instance supports it, with the account's notification policy
  from H2 carried into the subscription's filter options where the API
  allows, and a plain statement where it does not. The PWA app badge shows
  the H3 aggregate count on platforms that support it. Notification
  permission onboarding is separate from push subscription and from install,
  each asked at the moment it becomes relevant. Quiet hours live in the
  browser-surface settings from theme R and suppress local notifications
  without touching server markers. Lemmy-family accounts, lacking a push
  surface, get badge-on-open and background-refresh behaviour from O4, with
  the difference stated instead of smoothed over.
- **Half.** `client` and `db`.
- **Effort.** `L`.
- **First test.** Push subscription fixtures per capability state — supported,
  unsupported, denied permission — plus badge-count tests against the H3
  aggregate and a quiet-hours test proving markers stay untouched while
  alerts pause.

## H5. Mentions fast-path: reply where you landed

- **Why.** A mention notification that dumps the reader at a bare status
  with no conversation around it forces the two hardest clicks in the app
  before they can answer the person who wrote to them.
- **What.** Opening a mention or reply notification lands in the thread
  context — theme E1's detail view scrolled to the notification's object
  with its parent chain visible — with the inline reply composer from F3
  focused and the parent it will answer named. Mentions of the reader are
  highlighted in thread bodies only in this context, never as a global
  decoration. One gesture marks the notification read (H3 rules apply: it
  writes the marker, because the reader demonstrably arrived) and returns
  to the inbox at the same offset. A notification whose object was deleted
  shows the tombstone with the notification text and an honest "gone"
  state, instead of an error page.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Mention fixtures per software land scrolled to the right
  object with the composer armed for the right parent, deleted-object
  notifications render tombstones, and returning restores inbox offset.

## H6. Inbox digest editions

- **Why.** Not every reader wants live notifications, and live badges punish
  the reader with an always-negative count. Times Up's briefing editions
  proved this reader prefers a bounded bundle at chosen times; the inbox
  deserves the same shape.
- **What.** Optional digest editions assemble, locally and deterministically,
  a bounded review bundle at reader-chosen times: mentions first, then
  replies, then grouped boosts and favourites truncated with counts, then
  follow requests. The edition is a queue with a done screen in the A6
  style — read, skipped, left — and generates no summary prose: entries are
  the real notifications, grouped and ordered, with the grouping receipts
  from H2. Editions never mark anything read by existing; working through
  one does that item by item under H3. Digests are an alternative to live
  push (H4), and enabling both is allowed with the overlap stated.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Digest assembly fixtures produce the documented ordering
  and truncation on a mixed inbox, and a digest run provably writes no
  server markers until items are individually handled. H6 is a producer for A6's bounded-
  queue engine (and J5's sessions), not a third queue runner.
