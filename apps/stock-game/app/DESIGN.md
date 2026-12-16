# Stock Game — design

What this app should look like and feel like. How to build it lives in
`AGENTS.md` in this directory and the repo-root `AGENTS.md`, and those
files win where this one points at a rule. This file states look and feel
only.
Scope: the paper-trading SPA in `app/` (`sg-*` elements). The API and `shared/` contract have no look.

## Source of truth for values

Token values live in `src/styles.css`. Read them there. Do not copy
hex values or font stacks into this file — a copied value drifts silently
when the stylesheet changes, and nothing fails when it does.

## Look

A terminal-quiet trading desk: dark navy surfaces, tabular numbers,
green/red reserved strictly for money direction. The portfolio
graph is the product; chrome is a thin nav and cards. This app is
decorator-free Lit by exception (see `AGENTS.md`) — the look does
not depend on that, but component styles follow the same rule:
styles live with their elements.

## Token roles

Names only. Values are in `src/styles.css`. Every token below is
consumed.

- Surface: `--bg`, `--bg-elevated`, `--bg-hover`, `--border` — page,
  cards/nav, hover fill, hairlines.
- Text: `--text`, `--text-muted` — body copy and secondary labels.
- Accent: `--accent` — primary action and active nav. Filled accent
  buttons carry white text set in the stylesheet (no on-accent token
  exists here; do not invent one-off values in components).
- Money: `--positive`, `--negative` — gains/losses and, by extension,
  errors. Money colour is direction, never decoration: a price that
  did not move gets neither colour.

## Components

- Shell and shared styles (`src/components/shell/`): nav, layout,
  cards, tables, form controls from `src/styles.css`.
- Dashboard and portfolio chart (`src/components/dashboard/`):
  performance graph (lightweight-charts) and stat cards.
  Positive/negative colour by direction only. Tabular figures are
  used on table numerals, not on stat values.
- Trade, orders, portfolio, settings views
  (`src/components/trade/`, `src/components/orders/`,
  `src/components/portfolio/`, `src/components/settings/`): form and
  table surfaces on `--bg-elevated`.

Components consume the tokens above. A component that needs a colour
value not in `styles.css` is a design change: add the token there first.

## Motion

Motion rules come from the repo-root `AGENTS.md`. Rates and prices
move on a schedule set by the API; the UI confirms state by changing
values, not by animating them.

## Do and don't

- Do keep money columns tabular and colour-by-direction only.
- Do reserve `--positive`/`--negative` for direction and errors.
- Component styles repeat token values as `var(--token, #hex)`
  fallbacks so elements render standalone (see `AGENTS.md`). That
  duplication is required here: when a token value changes in
  `src/styles.css`, update its fallbacks in the same change. Do not
  invent new colour values in components.
- Do not add per-stock charts; link out (see `AGENTS.md`).
