# G. People and communities

Part of the [Eightball moonshot](../MOONSHOT.md).

A fediverse client that can show posts but not people is a billboard, not a
community tool. Today the app knows creators only as bylines on post cards
and communities only as the current instance's list. This theme makes people
and groups first-class: profiles that resolve across servers, follow graphs
the reader can actually manage, lists that become lanes, and moderation
controls — block, mute, domain — presented once and executed in whichever
software's vocabulary the target lives in.

## G1. Unified profile view

- **Why.** Tapping an author today does nothing. The byline is the most
  tapped thing on the card and the app wastes it. Profiles are also where
  follow, block, and mute decisions get made, so this view carries actions,
  not just biography.
- **What.** One profile surface for any account the app can name, loaded
  through whichever connected server can resolve it, with the canonical acct
  and home instance in the header and the loading server labelled when they
  differ. The surface shows the account's statuses or posts as a lane,
  pinned items where the software provides them, follower and following
  counts with lists where the API allows, and follow state for the signed-in
  account with its execution server named. Remote actors with no local
  presence still render: a Lemmy creator seen from a Mastodon account shows
  their posts and their address, with follow offered through the resolving
  server, not faked.
- **Half.** `client`.
- **Effort.** `L`.
- **First test.** Profile fixtures for a local account, a remote account
  resolved through a second server, and an actor with no followable surface:
  each renders with correct provenance and follow state.

## G2. Community and group parity

- **Why.** A Lemmy community and a Mastodon group actor are the same social
  object wearing different API clothes, and readers constantly land on one
  from the other: a community link shared into a Mastodon timeline, a group
  mentioned in a Lemmy post. The app should treat arrival at either as
  arrival at a group.
- **What.** One group surface renders a Lemmy or PieFed community (posts,
  subscribers, subscribe state, rules from C5) and a Mastodon group account
  (its statuses, its follow state, the fact that posting to it means
  addressing it, not posting "to a community page"). The differences are
  labelled in place: subscribe versus follow, post-to versus mention. Group
  actions route through the executing account's software, and the surface
  says which account that will be before the action, not after.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Fixtures for a Lemmy community and a Mastodon group render
  the same surface skeleton with software-correct verbs, and a group reached
  remotely through a second server offers its actions through that server.

## G3. Follows management

- **Why.** Following is set at signup-defaults time on most clients and then
  never revisited, so home timelines fossilize. A reader who cannot audit
  who they follow will eventually blame the algorithm that does not exist.
- **What.** A follows surface per account: Mastodon following list with
  unfollow, incoming follow requests with approve and reject where the
  account requires approval, and Lemmy and PieFed subscribed-community lists
  with unsubscribe. Remote follows (following a Lemmy community from
  Mastodon) appear with their executing server named. Bulk review is grid-
  based with per-row actions and a dry-run count before anything executes,
  in the import-workbench style this repo already proved in Times Up.
  Changes record intent in the database first (DB-first, per the app
  rules), write through to the instance, and patch caches from the
  response.
- **Half.** `client`.
- **Effort.** `L`.
- **First test.** Management fixtures per software: lists render with remote
  entries labelled, approve and reject round-trip through mocked providers,
  and a bulk unfollow dry-run count matches the rows it would touch.

## G4. Lists as lanes

- **Why.** Mastodon lists are the reader's own editorial tool — close
  friends, work, the funny accounts — and they are trapped in the web UI
  today. In this app a list should be a lane like any other source.
- **What.** Mastodon lists list, create, rename, delete, and membership-edit
  through the provider, and any list can be added as a lane source in theme
  A or pinned as its own lane with A3 filters on top. List membership edits
  show the account resolver's canonical acct so adding "alice" never lands
  on the wrong alice@host. Lemmy and PieFed have no lists; their equivalent
  surface is the saved-search and community-set lanes from themes I and A,
  and the UI says that plainly instead of implying a list exists where it
  does not.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** List CRUD against mocked Mastodon fixtures, a list added
  as a lane source flows items into the merger, and a Lemmy account shows
  the honest absent state.

## G5. People discovery

- **Why.** Search finds people you already almost know. Discovery is the
  other half: suggestions, mutuals, and instances' trending accounts are how
  follow graphs grow past the signup defaults.
- **What.** A people lane combines each connected server's own suggestion
  and trending-account endpoints where its capability record says they
  exist, resolved to canonical accts with home instances, and annotated with
  why each account surfaced ("trending on mastodon.social", "followed by two
  accounts you follow here" — computed locally from follow data the reader
  already fetched, never uploaded). One-tap follow routes through the
  executing account with its server named. Discovery never auto-follows
  anything, and suggestions from servers without endpoints are simply
  absent, labelled absent.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Discovery fixtures: suggestion sources merge with
  provenance intact, mutual annotations compute from fixture follow lists,
  and an instance without suggestions contributes nothing and errors nothing.

## G6. Block, mute, and domain controls in one drawer

- **Why.** "I never want to see this again" targets a person, a community,
  or a whole server, and each software exposes a different subset under a
  different name. Three separate settings pages teach readers to give up.
- **What.** One moderation drawer, opened from any profile, post, or group,
  offering the verbs the target's software supports: block and mute for
  accounts, block for communities and instances on Lemmy-family servers,
  domain block and domain mute on Mastodon where the API allows. Each verb
  states its scope and reversibility in plain words before executing.
  Muted and blocked state reads back from the server where the API provides
  it, so the drawer is truthful after a reinstall, and local-only hides from
  theme J stay visibly separate from server-side moderation. Bulk domain
  actions from a lane are deliberately absent: server-level decisions stay
  one-target-at-a-time.
- **Half.** `client`.
- **Effort.** `M`.
- **First test.** Drawer fixtures per software and target kind: correct verb
  sets, scope copy, and execute-and-readback round-trips, including a
  Mastodon domain mute that provably does not touch Lemmy state.
