# Clipstack — design

What this app should look like and feel like. How to build it lives in
`AGENTS.md` in this directory and the repo-root `AGENTS.md`, and those
files win where this one points at a rule. This file states look and feel
only.
Scope: the `cs-*` import and watch UI.

## Source of truth for values

Token values live in `src/styles/global.css`. Read them there. Do not copy
hex values or font stacks into this file — a copied value drifts silently
when the stylesheet changes, and nothing fails when it does.

## Look

Full-screen vertical video, TikTok-shaped, deliberately plain chrome:
dark surfaces, one accent, nothing competing with the video itself.
This app is vanilla DOM (`ClipElement`), not Lit — see its `AGENTS.md`.
The look follows the scroll, not the other way round.

## Token roles

Names only. Values are in `src/styles/global.css`.

- Surface: `--bg`, `--surface`, `--surface-hover`, `--border`.
- Text: `--text`, `--text-soft`, `--text-dim`.
- Accent: `--accent` with `--on-accent` — primary actions and progress.
- Rail toggle: `--scrim` and `--scrim-strong` — translucent background
  of the rail-toggle button over video (normal and hover).
  `--backdrop` is declared but not yet consumed; reserved.
- Elevation: `--shadow`.

## Components

- Watch view (`src/web-components/watch-view/watch-view.css`): the
  video stage. Controls overlay the video and stay translucent.
- Import view (`src/web-components/import-view/import-view.css`): a
  form surface, flat and quiet against the watch view.
- Progress sidebar (`src/web-components/progress-sidebar/progress-sidebar.css`):
  import progress in the accent, on surface.

Components consume the tokens above as they are wired in; the reserved ones noted above are not yet consumed. A component that needs a colour
value not in `global.css` is a design change: add the token there first.

## Motion

Motion rules come from the repo-root `AGENTS.md`. Scroll position is
saved state in this app; do not animate anything that fights it.

## Do and don't

- Do keep the video the highest-contrast element; chrome recedes.
- Do reserve `--accent` for actions and progress.
- Do not copy token values into components or documents. Reference the
  custom property.
- Do not restyle the shared `vertical-scroll-component` from here.
