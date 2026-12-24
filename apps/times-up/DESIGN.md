# Times Up — design

What this app should look like and feel like. How to build it lives in
`AGENTS.md` in this directory and the repo-root `AGENTS.md`, and those
files win where this one points at a rule. This file states look and feel
only.

## Source of truth for values

Token values live in `app/src/styles/global.css`. Read them there. Do not
copy hex values or font stacks into this file.

## Look

A private reading desk: a newspaper masthead on the front page, an article
reader with serif headlines, warm paper in light and ink-warm charcoal after
dark. Vermilion deadline-stamp accent in light, amber in dark. Quiet,
editorial, ink-on-paper. Content stays the highest-contrast thing on screen;
chrome stays neutral.

## Themes

Defined in `app/src/styles/global.css`, values there only:

- Default (`:root, [data-theme='light']`): light paper.
- `[data-theme='dark']` and `[data-theme='oled']` override the OS
  preference, so a user choice beats the media query.

## Token roles

Names only. Values are in `app/src/styles/global.css`.

- Surface: `--bg`, `--panel-bg`, `--sidebar-bg`, `--input-bg`,
  `--hover`, `--active-bg`, `--row-border`, `--border`.
- Text: `--text`, `--text-muted`.
- Accent: `--accent` (fill), `--accent-text` (accent as small text),
  `--on-accent` (text on an accent fill), `--active-text`,
  `--focus-ring`.
- State: `--danger`, `--star-color`.
- Badges: `--badge-bg`, `--badge-text`.
- Marks: `--mark-1` .. `--mark-4` (reader highlight swatches).
- Layout: `--font-family`, `--font-display` (serif display for the
  nameplate and article headlines).
- Radii: `--radius-s`, `--radius-m`, `--radius-l`, `--radius-pill`.
- Elevation: `--shadow`.

## Do and don't

- Do keep article body text the highest-contrast thing on screen.
- Do reserve `--accent` for fills, progress bars and `accent-color`;
  use `--accent-text` for links and active states.
- Do not introduce a second accent alongside `--accent`.
- Do not copy token values into components or documents. Reference the
  custom property.
