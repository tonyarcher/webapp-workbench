# Fitness tracker — design

What this app should look like and feel like. How to build it lives in
`AGENTS.md` in this directory and the repo-root `AGENTS.md`, and those
files win where this one points at a rule. This file states look and feel
only.
Scope: the tracker UI in `app/` (the `ft-*` elements). The API has no look.

## Source of truth for values

Token values live in `src/styles/global.css`. Read them there. Do not copy
hex values or font stacks into this file — a copied value drifts silently
when the stylesheet changes, and nothing fails when it does.

## Look

A training log, not a dashboard: dark green-tinted surfaces, one mint
accent, numbers first. Charts summarise lifts and measures; the
current view is held in memory (see `AGENTS.md`), so the screen
should feel like a notebook page, not a report.

## Token roles

Names only. Values are in `src/styles/global.css`.

- Surface: `--bg`, `--surface`, `--surface-hover`, `--border`.
- Text: `--text`, `--text-soft`, `--text-dim`.
- Accent: `--accent` with `--accent-soft` and `--on-accent` —
  primary actions and chart series. Text on the accent uses
  `--on-accent`.
- Danger: `--danger` — errors and destructive actions. `--danger-soft`
  is its tinted fill and is declared but not yet consumed; reserved
  for danger backgrounds.
- Type: the body font stack and `color-scheme` are set in
  `src/styles/global.css`.

## Components

- Dashboard (`src/web-components/dashboard-view/dashboard-view.css`):
  at-a-glance totals. Numbers are the loudest type.
- Lifts and measures (`src/web-components/lifts-view/lifts-view.css`,
  `src/web-components/measure-view/measure-view.css`): the log
  itself, rows on surface.
- Charts (`src/web-components/chart/chart.css`,
  `src/web-components/chart-view/chart-view.css`): series in the
  accent; axes and labels in text-dim/soft.
- Import (`src/web-components/import-view/import-view.css`): matches
  the form surfaces; health payloads are never displayed raw
  (see `AGENTS.md`).

Components consume the tokens above as they are wired in; the reserved ones noted above are not yet consumed. A component that needs a colour
value not in `global.css` is a design change: add the token there first.

## Motion

The reduced-motion block in `src/styles/global.css` already collapses
animation and transition durations. Do not add motion that bypasses it.

## Do and don't

- Do keep lift/measure numbers scannable before chrome.
- Do reserve `--danger` for errors and destructive actions.
- Do not copy token values into components or documents. Reference the
  custom property.
- Do not display raw sample payloads. They are health data.
