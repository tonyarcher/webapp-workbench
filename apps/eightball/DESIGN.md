# Eightball — design

What this app should look like and feel like. How to build it lives in
`AGENTS.md` in this directory and the repo-root `AGENTS.md`, and those
files win where this one points at a rule. This file states look and feel
only. Product direction for future slices lives in `MOONSHOT.md` and the
`moonshot/` theme files beside it; this file describes the shipped look.

## Source of truth for values

Token values live in `src/styles/global.css`. Read them there. Do not copy
hex values or font stacks into this file — a copied value drifts silently
when the stylesheet changes, and nothing fails when it does.

## Look

A fediverse reader built for vertical scrolling: dense post cards stacked
in one continuous feed, quiet surfaces, voting and pinning as the only
loud state. Dark by default. Content from the instance is the colour;
chrome stays neutral so posts carry the page.

## Themes

Defined in `src/styles/global.css`, values there only:

- Default (`:root`): dark.
- Light follows `prefers-color-scheme: light` unless overridden.
- Explicit `[data-theme='dark']` / `[data-theme='light']` on `:root`
  win over the media query, so a user choice beats the OS preference.

## Token roles

Names only. Values are in `src/styles/global.css`. Every token below is
consumed by at least one component stylesheet in `src/`.

- Surface: `--bg`, `--surface`, `--surface-hover`, `--border` —
  page, card, hovered card, hairline.
- Text: `--text`, `--text-soft`, `--text-dim` — primary, secondary,
  and tertiary copy.
- Accent: `--accent` with `--on-accent` — links and primary actions.
  Text on the accent uses `--on-accent`.
- Vote: `--upvote`, `--downvote` — vote state in post cards. They are
  also the de facto general state colours today: `global.css` defines
  no error token, so forms and errors reuse `--downvote` (error /
  danger), `--upvote` (success), and `--pinned-fg` (warning). That
  reuse is debt, not intent. When a component is next touched, the fix
  is a named error/ok token pair in `global.css`, not wider reuse.
- Pinned: `--pinned-bg`, `--pinned-fg` — pinned-post treatment (plus
  the warning reuse above).
- NSFW: `--nsfw-bg`, `--nsfw-fg` — the gated-content treatment. Keep
  it visually distinct from `--downvote`; the two must not read as the
  same state.
- Layout: `--topbar-height` — fixed top bar height, consumed by the
  shell layout.
- Elevation: `--shadow`.
- Type: the body font stack and `color-scheme` are set in
  `src/styles/global.css`, per theme.

## Components

- Post cards (`src/web-components/post-card/post-card.css`) in the
  scroll feed (`src/web-components/scroll-feed/scroll-feed.css`) are
  the page. Everything else is navigation around them.
- The top bar and account controls
  (`src/web-components/app-shell/app-shell.css`,
  `src/web-components/account-button/account-button.css`) stay flat
  and quiet so the feed stays loud.
- Settings (`src/web-components/settings-view/settings-view.css`)
  follow the same surface/text tokens; settings get no separate palette.

Components consume the tokens above. A component that needs a colour
value not in `global.css` is a design change: add the token there
first, in every theme block that defines its siblings. Two exceptions
exist today and work only through their fallbacks: `--accent-strong`
(post card, falls back to `--accent`) and `--bg-elevated` (wire
view, falls back to `--bg`) are referenced but never declared.
Declare them in `global.css` or drop the wrapper when those files
are next touched.

## Motion

This app's `global.css` defines no reduced-motion block; motion rules
come from the repo-root `AGENTS.md`. Scrolling is the interaction —
do not add motion that fights the scroll position or the saved feed
state.

## Do and don't

- Do keep post content the highest-contrast thing on screen.
- Do reserve `--upvote` / `--downvote` for vote state and
  `--pinned-*` for pinned posts in new code. Do not add new
  general-state reuse of them; the existing reuse is listed above as
  debt with its fix.
- Do not introduce a second accent alongside `--accent`.
- Do not copy token values into components or documents. Reference the
  custom property.
- Do not restyle the shared `vertical-scroll-component` from here; it
  is shared infrastructure with its own look.
