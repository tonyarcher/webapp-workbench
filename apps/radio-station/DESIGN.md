# Radio Station (Pulse 101) — design

What this app should look like and feel like. How to build it lives in
`AGENTS.md` in this directory and the repo-root `AGENTS.md`, and those
files win where this one points at a rule. This file states look and feel
only.
Scope: the `rs-*` playlist/week UI.

## Source of truth for values

Token values live in `src/styles/global.css`. Read them there. Do not copy
hex values or font stacks into this file — a copied value drifts silently
when the stylesheet changes, and nothing fails when it does.

## Look

A station log sheet in the dark: warm off-white text, one amber
accent for the selected/generated week, red reserved for on-air.
Lists do the work — weeks, days, tracks — with the now-playing bar
as the single loud element.

## Token roles

Names only. Values are in `src/styles/global.css`.

- Surface: `--bg`, `--surface`, `--border`, `--row-border` — page,
  panels, structural and row hairlines. `--surface-hover` is declared
  but not yet consumed; reserved for hover fills.
- Text: `--text`, `--text-soft`, `--text-dim`.
- Accent: `--accent` with `--accent-soft` and `--on-accent` — the
  generated week and primary actions. Text on the accent uses
  `--on-accent`.
- On air: `--on-air` — the live/now-playing indicator only. Do not
  reuse it for generic emphasis.
- Danger: `--danger` with `--danger-soft` — errors and destructive
  actions, filled and tinted forms.
- Type: the body font stack and `color-scheme` are set in
  `src/styles/global.css`.

## Components

- Now playing (`src/web-components/now-playing/now-playing.css`):
  the on-air bar, `--on-air` indicator on surface.
- Week list (`src/web-components/week-list/week-list.css`): rows
  separated by `--row-border`; generated week in the accent.
- Day filter (`src/web-components/day-filter/day-filter.css`):
  filter chips on `--border`.
- Toolbar (`src/web-components/toolbar/toolbar.css`): generate and
  weight controls. Flat against the lists.

Components consume the tokens above as they are wired in; the reserved ones noted above are not yet consumed. A component that needs a colour
value not in `global.css` is a design change: add the token there first.

## Motion

Motion rules come from the repo-root `AGENTS.md`. The last generated
week resumes on refresh (see `AGENTS.md`); do not animate state in
ways that fight that resume.

## Do and don't

- Do keep track rows scannable; the now-playing bar is the exception
  that gets to be loud.
- Do reserve `--on-air` for what is actually on air.
- Do not copy token values into components or documents. Reference the
  custom property.
