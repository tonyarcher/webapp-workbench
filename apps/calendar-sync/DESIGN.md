# Calendar Sync — design

What this app should look like and feel like. How to build it lives in
`AGENTS.md` in this directory and the repo-root `AGENTS.md`, and those
files win where this one points at a rule. This file states look and feel
only.
Scope: the `cal-*` source/sync UI.

## Source of truth for values

Token values live in `src/styles/global.css`. Read them there. Do not copy
hex values or font stacks into this file — a copied value drifts silently
when the stylesheet changes, and nothing fails when it does.

## Look

A small utility surface: source cards, connection state, last-sync
stats, a progress bar. Status must read at a glance — connected,
error, syncing — because that is the whole product. Dark, single
accent, no decoration.

## Token roles

Names only. Values are in `src/styles/global.css`.

- Surface: `--bg`, `--surface`, `--surface-hover`, `--border`.
- Text: `--text`, `--text-soft`, `--text-dim`.
- Accent: `--accent` with `--on-accent` — primary actions.
- State: `--danger` (failed sync / errors), `--ok` (connected /
  succeeded). State colours carry meaning; do not decorate with them.
- Elevation: `--shadow` is declared but not yet consumed; reserved.
- Type: the body font stack and `color-scheme` are set in
  `src/styles/global.css`.

## Components

- Source cards (`src/web-components/source-card/source-card.css`):
  one provider per card, state coloured by `--ok`/`--danger`.
- Progress bar (`src/web-components/progress-bar/progress-bar.css`):
  sync progress in the accent.
- App shell (`src/web-components/app-shell/app-shell.css`): page frame.

Components consume the tokens above as they are wired in; the reserved ones noted above are not yet consumed. A component that needs a colour
value not in `global.css` is a design change: add the token there first.

## Motion

The reduced-motion block in `src/styles/global.css` already collapses
animation and transition durations. Do not add motion that bypasses it.

## Do and don't

- Do make connection/sync state legible before anything else.
- Do reserve `--ok` and `--danger` for status.
- Do not copy token values into components or documents. Reference the
  custom property.
- Do not log or display credential material anywhere near this UI
  (see `AGENTS.md`).
