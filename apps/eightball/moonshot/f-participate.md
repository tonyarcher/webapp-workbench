# F. Participate

Part of the [Eightball moonshot](../MOONSHOT.md).

The app today is a read-only window with a login button. Everything in this
theme turns reading into participating, on whichever server the object lives,
with the software's own verbs: upvotes and comments on Lemmy, favourites and
boosts on Mastodon, PieFed's probed subset. Participation is where a client
earns trust or loses it in one bad write — a post sent to the wrong account,
a draft lost to a flaky connection, a boost given to a direct message. So
this theme is built around three promises: the target account and instance
are always visible before sending, no typed text is ever lost to a network
failure, and every action maps to the software's real endpoint or renders
disabled with the reason why.

## F1. Compose for Lemmy and PieFed communities

- **Why.** Reading a community you cannot post to turns the app into a
  billboard. Lemmy and PieFed posting — title, body, link or image, NSFW and
  language flags — is the baseline write this client owes its first users.
- **What.** A composer for community posts: community picker that resolves
  remote communities by name-with-instance as well as from the subscribed
  list, title with the instance's length limit enforced as you type, body,
  optional link URL or image upload through theme M, NSFW and language
  flags, and a plain-language preview of where it will appear. Posting
  requires a signed-in account on that instance; the header names the
  account and instance the post will land on. Edit and delete of your own
  posts ride the same composer in edit mode where the provider supports
  them, with the instance's edit window stated rather than discovered.
- **Half.** `client`.
- **Effort.** `L`.
- **First test.** Composer DOM tests per provider: community resolution,
  limit enforcement, signed-out state, and a mocked successful post landing
  in the community lane.

## F2. Compose for Mastodon, with audience first

- **Why.** A Mastodon status is a audience decision before it is a text box:
  public, unlisted, followers-only, or direct, with a content warning, polls,
  and media alt text attached. A generic tweet-shaped box would get at least
  one of these wrong per post.
- **What.** A status composer whose first control is visibility, labelled in
  consequence language ("anyone on any server can see this" versus "only
  people you mention"), followed by the content-warning toggle, the text
  box with the instance's character limit and counter, media attachment with
  alt-text prompts from theme M, an optional poll builder, and reply-to and
  thread-chaining affordances. Local-only posting appears only when the
  instance advertises it. The send button names the account it will post as.
  Direct-message composition is a visibility choice here, not a separate
  secret inbox, and the composer says so.
- **Half.** `client`.
- **Effort.** `L`.
- **First test.** Composer fixtures per visibility: limits, CW toggle,
  poll-shape validation, and media-without-alt-text prompting all behave,
  and no send path exists without an account named in the header.

## F3. Reply and comment everywhere, drafts included

- **Why.** Replies are the fediverse's group chat and Lemmy's comment
  section at once. Burying reply behind a navigation away from the thread
  guarantees readers will read plenty and say nothing.
- **What.** Inline reply from detail and thread views, and from a scroll
  item's action bar, preserving parent context invisibly: the reader types,
  the app knows what it answers. Drafts persist per parent object in
  IndexedDB the moment text lands, restore on return, and survive an account
  switch as drafts belonging to the account that started them. Sending uses
  the parent object's own software and instance, never the currently active
  one, and the composer header proves it. Rate limits and instance
  slow-mode responses surface the instance's own message with a retry time.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Draft round-trips per parent across an account switch, a
  reply sent under a non-active parent's account lands on the right object
  in mocked provider tests, and a rate-limited send keeps its draft.

## F4. React and amplify: one action bar, software-correct verbs

- **Why.** Upvote, favourite, boost, bookmark, save — five verbs, two
  software vocabularies, one thumb. The action bar must speak the object's
  own language or it will teach readers that boosts are free and downvotes
  exist on Mastodon.
- **What.** A single action bar renders each object's verbs from its
  capability record (theme S): Lemmy shows upvote, downvote, save, reply,
  share; Mastodon shows favourite, boost, bookmark, reply, share, with no
  downvote anywhere it does not exist; PieFed shows its probed subset. Counts
  update from responses, undo windows cover reversible verbs, and boosting a
  non-public status is impossible by construction rather than by error
  message. Actions taken from a deduped copy (theme A4) name the copy's
  instance in the confirmation tooltip. Anonymous state shows the sign-in
  affordance in place of dead buttons.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Action-bar fixtures per software and visibility: correct
  verb sets, no impossible verbs, undo restores counts, and a rejected
  action rolls its count back with the instance's error shown.

## F5. Outbox: no typed text lost

- **Why.** Fediverse instances are unevenly reliable, and mobile connections
  are worse. A composer that loses a paragraph to a timeout is a composer
  readers abandon after the second loss.
- **What.** Every send goes through a persistent outbox in IndexedDB: the
  composed payload, target account and instance, and attempt state are
  written before the first network call, per the app's DB-first rule. Failed
  sends retry with capped backoff, show in an outbox surface with the
  instance's error verbatim, and can be edited, retried now, or discarded
  deliberately. A session death mid-queue pauses only that account's items
  with a re-auth prompt; other accounts keep sending. The outbox is visible
  from every composer and from the shell badge, so queued work is never a
  surprise state.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Outbox smoke tests: a killed-mid-send payload survives a
  simulated reload, retry ordering is per-account, and a token expiry pauses
  one account's queue while another account's items complete.

## F6. Confirmations, edits, and irreversible things

- **Why.** Delete, boost-undo windows, visibility mistakes, and posting to
  the wrong account are the four ways fediverse clients hurt people. Each
  deserves friction exactly proportional to its irreversibility.
- **What.** A confirmation grammar shared by every destructive or
  hard-to-reverse action: the object, the account, the instance, and the
  audience consequence in plain words, with the destructive verb last and
  never pre-focused. Deletes re-check ownership against the server response
  instead of trusting local state. Edit flows state the software's real
  rules — Mastodon edits keep the original audience and push an update,
  Lemmy edits have instance windows — and disable themselves when the window
  has closed. Cross-posting one text to several accounts is an explicit
  multi-target send (theme F5 outbox entries per target), never a silent
  fan-out, and each target can fail independently.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Confirmation fixtures for delete, boost, and multi-target
  send: required fields, focus placement, per-target failure independence,
  and closed-edit-window disabling are all asserted.
