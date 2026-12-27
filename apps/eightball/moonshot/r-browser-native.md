# R. Browser-native surface

Part of the [Eightball moonshot](../MOONSHOT.md).

Times Up's S theme proved a browser reader can earn the phone home screen:
install prompt, permission onboarding at the right moment, badge counts,
service-worker actions, background refresh without a resident process.
This app is already an installable PWA with a stamped service worker, so
the surface exists — what is missing is everything account-shaped: install
copy that understands instances, permissions asked in fediverse order,
badges that aggregate honestly across accounts, and a limits page that
tells the truth about browsers instead of letting readers discover it.

## R1. Install prompt and instance-first onboarding

- **Why.** The first screen a new reader meets should teach the one idea
  the whole fediverse runs on — pick a server, then an account — instead
  of dropping them into a default instance's firehose with no install
  story attached.
- **What.** Onboarding runs in order: choose software (Lemmy-family or
  Mastodon, in consequence language), pick or type a server through L1's
  probe-gated picker, optionally sign in now or browse first. Browse-first
  is a real state with its actions disabled-with-reason, not a failed
  sign-in. The install affordance captures the platform prompt and offers
  it after the first server is added — the moment "I live here now" is
  true — with the app's storage and offline behaviour summarized in the
  same breath (O1's pack, honestly sized). Declining install is remembered
  and re-offered only on explicit settings action.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Onboarding DOM fixtures per path (sign-in now, browse
  first, decline install), and the install prompt appears only after a
  server exists in the store.

## R2. Notification permission onboarding and quiet hours

- **Why.** Three different asks live under the word "notifications": the
  browser permission, the instance push subscription (H4), and local app
  alerts. Asking them in the wrong order — or all at once — gets all three
  refused.
- **What.** Permission onboarding asks at the moment of value: browser
  permission when the reader enables push for an account, instance
  subscription immediately after, local alerts when the first digest or
  badge setting is touched. Each ask states what it controls and what it
  does not; quiet hours (a window with a timezone-naive local schedule,
  stated as such) suppress local surfaces without altering server markers
  or push subscriptions, and the settings copy says exactly that. Denials
  at any layer degrade to the next layer down with the current state
  visible in settings, never to a nag loop.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Permission-state fixtures per layer and browser-denial
  state: asks occur in order at their trigger moments, quiet hours pause
  local alerts while leaving markers untouched, and denial paths render
  the degraded state.

## R3. App badge and service-worker notification actions

- **Why.** A tapped push notification that opens the app at the home lane
  instead of the mention it describes is a broken promise at the exact
  moment the reader trusted it. The badge, meanwhile, is a number the
  reader will check a hundred times a day.
- **What.** Service-worker notification clicks route to the exact object:
  notification actions carry their account, instance, and object id in the
  payload (no credentials, ever), and the opened app resolves through E1
  or I2 and lands scrolled to the object with H5's reply fast-path armed
  when the type is a mention. The app-icon badge shows H3's aggregate
  unread across accounts on platforms that support badging, and clears
  only on real marker writes — cold opens and cache clears recompute from
  the servers, never from a persisted local guess presented as truth.
  Action buttons on notifications (reply-in-place where the platform
  allows, mark-read) execute through the same provider verbs as in-app
  actions, with failures surfaced on next open.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Notification payload fixtures route to the right object
  and account after a cold start, badge counts recompute identically from
  server markers after a cache clear, and a failed notification action
  surfaces visibly on open.

## R4. Background sync for the outbox

- **Why.** F5's outbox retries while the app is open. The other half of
  "no typed text lost" is the phone going away: a queued reply should send
  when connectivity returns without the reader reopening the app to bless
  it.
- **What.** Outbox items register a background sync tag where the platform
  supports it, so the service worker attempts the send on reconnect under
  O4's rules (per-account identity re-verified, generation-checked, capped
  attempts with the failure recorded for the next open). Where Background
  Sync is unavailable, the outbox surface states that sending waits for
  the next open and shows the queue it will drain, instead of implying a
  background attempt happened. Sync never sends for a removed or expired
  account; those items pause with their F5 explanations intact.
- **Half.** `client` and `db`.
- **Effort.** `M`.
- **First test.** Sync-tag registration fixtures per platform support
  state, a simulated reconnect drains a queue in per-account order, and
  an expired account's items provably attempt nothing.

## R5. Privacy and platform limits, written down in the app

- **Why.** This client runs on other people's servers, inside browsers with
  opinions: CORS blocks some instances outright, iOS restricts background
  work and media autoplay, token storage in IndexedDB is one script away
  from every token. Readers deserve the truth in the settings surface, not
  in a blog post they will never find.
- **What.** A limits page, maintained beside the code it describes:
  token storage and its threat model in plain words, what never leaves the
  device (local mutes, boards, archive search, balance meter), what each
  server necessarily sees (in local-only mode, requests from the reader's IP
  to that server, with nothing routed through a first-party relay; S9's
  opt-in delegated relay is the sole exception and must be named as such
  when enabled),
  browser-specific constraints as they apply on the current platform, and
  the CORS truth from N4 with the affected-server state named when it
  applies. The page is linked from onboarding, token-expiry prompts, and
  export — the three moments a reader is actually asking this question.
- **Half.** `client`.
- **Effort.** `S`.
- **First test.** The limits page renders from a single copy source with
  platform-conditional sections, and links from the three trigger surfaces
  land on the right section.
