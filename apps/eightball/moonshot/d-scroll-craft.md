# D. Scroll craft

Part of the [Eightball moonshot](../MOONSHOT.md).

The vertical scroll is the product. Everything else in this moonshot is
plumbing that feeds it or reading that deepens it, but the moment-to-moment
feel of thumb, media, and snap is what this app is for. The shared component
in `apps/vertical-scroll-component` already owns the viewport, the slides,
media rendering, and embed playback, and the eightball scroll feed already drives
it from infinite Lemmy and PieFed queries. This theme is about finishing the
craft there: a gesture grammar worth learning, media sessions that respect
the reader and the data plan, keyboard parity, and the unglamorous preload
and restoration work that decides whether the scroll feels instant or seasick.
Changes that belong to every consumer of the shared component land in the
shared component; changes that are fediverse-specific stay in this app.

## D1. A gesture grammar worth learning

- **Why.** Today the scroll is one gesture deep: flick, watch, flick. The
  reader's thumb is otherwise idle, and every action means leaving the scroll
  or hunting a small button. Clipstack and its sibling vertical scrollers in
  this repo prove the thumb can carry the whole interface.
- **What.** A documented gesture set: tap zones for play-pause and chrome,
  swipe or flick actions for the two highest-frequency verbs per software
  (vote or favourite, save or bookmark), long-press for the item menu, and
  double-tap as the single most-liked verb. Every gesture has a button
  equivalent and a keyboard equivalent; gestures accelerate, they never gate.
  The grammar is configurable per action, persisted, and shown in the help
  surface from theme T. Haptics-free by design: this is a web PWA, and silent
  visual confirmation (a rising glyph, a filled heart) replaces buzz.
- **Half.** `client` and `shared`.
- **Effort.** `L`.
- **First test.** Shared-component tests fire each gesture against a fixture
  item and assert the emitted action, and DOM tests prove every gesture verb
  is reachable by button and keyboard with the same result.

## D2. Media sessions: autoplay, sound, and data discipline

- **Why.** A vertical video feed that blasts audio in a quiet room, or burns
  a mobile data plan on prefetched video, teaches readers to keep the app
  muted and distrustful. The shared component already handles embed playback;
  the session policy around it is the app's job.
- **What.** One media policy surface controls the scroll: autoplay on or off,
  start muted always (with an unmute that remembers per session, never
  against the OS), data-saver that blocks video preload on metered
  connections, and audio-focus rules so exactly one item can make sound.
  Auto-advance after a video ends is a per-lane setting, on for pure-video
  lanes, off for mixed timelines. Leaving the viewport pauses and rewinds
  past a threshold instead of resuming mid-shout later. Settings persist per
  account set and apply to the shared component without app-specific forks.
- **Half.** `client` and `shared`.
- **Effort.** `M`.
- **First test.** Shared-component media tests: only one slide plays audio at
  a time, data-saver suppresses preload, and auto-advance fires only when
  the lane setting allows it.

## D3. Keyboard and switch control parity

- **Why.** A scroll surface driven only by touch excludes keyboard and switch
  readers from the app's core experience, and leaves desktop readers with a
  mouse wheel and nothing else. The axe audits can catch missing names; they
  cannot catch a missing way to move.
- **What.** The scroll viewport is fully keyboard operable: arrows and j/k
  move between items, space toggles play, m toggles mute, f favourites or
  upvotes with shift for the negative verb, s saves, enter opens detail,
  backspace or escape returns. Focus lands visibly on the active item, moves
  with the snap rather than fighting it, and returns to the trigger after
  dialogs. The keyboard map is the same map the gesture grammar exposes, and
  both appear in the shortcuts sheet. Switch and remote patterns that send
  arrow and enter keystrokes work through the same paths with no extra mode.
- **Half.** `client` and `shared`.
- **Effort.** `M`.
- **First test.** Keyboard-only DOM tests walk a lane end to end — move,
  play, favourite, open, return — with focus assertions at each step, and
  the existing accessibility e2e still passes with the viewport focused.

## D4. Viewport restoration mechanics

- **Why.** Theme A5 decides where a lane resumes. This slice is the
  mechanics underneath: resize, rotation, back navigation, and tab restore
  currently risk landing the reader at a blank slide or the top of the lane,
  and a virtualized list makes every naive fix wrong in a new way.
- **What.** The scroll feed records the active item's canonical id and pixel
  offset from the viewport top, and restores them after relayout, geometry
  change, and history return, clamped when the item grew or vanished. The
  shared component exposes restoration as a supported operation so other
  consumers of the component stop hand-rolling it. Restoration never fires a
  network fetch by itself; it re-anchors into already-cached pages and lets
  the query layer refill around the anchor on its own schedule.
- **Half.** `client` and `shared`.
- **Effort.** `M`.
- **First test.** Component tests resize and rotate the viewport mid-lane and
  assert the active item and offset survive; a removed-anchor case clamps to
  the nearest surviving item instead of blanking.

## D5. Preload, near-end, and deflake hardening

- **Why.** The blank flash before the next item lands is the difference
  between an app and a slideshow, and the virtual list underneath has
  already needed a deflake branch in this repo's history. Performance work
  without regression fixtures is just optimism with a commit message.
- **What.** Look-ahead becomes a measured policy: media preload for the next
  two items, data preload at a scroll-velocity-aware distance, and near-end
  fetch thresholds tuned per connection quality from D2's data-saver state.
  The virtual list gets deterministic stress fixtures — variable-height
  items, ballooning text, instant account switches — that reproduce the
  historical flake classes on demand. Long-task and blank-flash budgets from
  theme O are measured against these fixtures in CI, so a regression fails
  the build instead of a reader's scroll. The permanent named regression
  fixtures behind these budgets are O6's suite; D5 tunes thresholds and
  policies against them.
- **Half.** `client` and `shared`.
- **Effort.** `L`.
- **First test.** The stress fixtures run under the existing component test
  suites plus count assertions that no blank slide is painted during a fast
  multi-item flick sequence at a throttled fetch rate.

## D6. In-scroll detail peek

- **Why.** The jump from a one-screen item to a separate detail page for
  every expansion — a long caption, the second photo, the alt text — breaks
  the scroll's spell and loses the reader's place in the lane.
- **What.** A peek layer expands inside the scroll: long text unfolds in
  place with a collapse affordance, image carousels swipe within the slide,
  image zoom and pan open in a contained layer that returns to the exact
  scroll offset on close, and the alt-text sheet reads description and
  sensitivity notes without navigating. Peeks are the shallow end of theme
  E's detail view, not a replacement: the peek answers "a bit more", the
  detail view answers "everything". Escape and back close the peek first
  and the lane second, in that order, always.
- **Half.** `client` and `shared`.
- **Effort.** `M`.
- **First test.** DOM tests open each peek kind from a scrolled position and
  assert the active item, offset, and focus all return intact on close.
