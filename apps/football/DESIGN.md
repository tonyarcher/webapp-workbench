# Football scorekeeping — design

What this app should look like and feel like. How to build it lives in
`AGENTS.md` in this directory and the repo-root `AGENTS.md`, and those
files win where this one points at a rule. This file states look and feel
only.
Scope: the live scorekeeping UI (`fb-*` shells and field).

## Source of truth for values

Token values live in `src/styles/global.css`. Read them there. Do not copy
hex values or font stacks into this file — a copied value drifts silently
when the stylesheet changes, and nothing fails when it does.

## Look

Night-game turf: near-black green surfaces, one bright accent for
the live state. The field and scorebug carry the broadcast feel in
a different register from basketball's hardwood and baseball's red
skin — same engine pattern, different look, per app.

## Token roles

Names only. Values are in `src/styles/global.css`.

- Surface: `--bg`, `--surface`, `--surface-hover`, `--border`.
- Text: `--text`, `--text-soft`, `--text-dim`.
- Accent: `--accent` with `--accent-soft` and `--on-accent` — the
  live/primary state. Text on the accent uses `--on-accent`.
- Danger: `--danger` with `--danger-soft` — declared but not yet
  consumed by any component; reserved for errors and destructive
  actions (filled and tinted forms).
- Teams: `--home`, `--away` — declared but not yet consumed. The
  field/scorebug currently carry team identity without them; when
  team colour is next wired in, these tokens are the values to use,
  one per side, never reused for unrelated state.
- Type: the body font stack and `color-scheme` are set in
  `src/styles/global.css`.

## Components

- Field (`src/web-components/field/field.css`, painted by
  `paintFieldSvg` in `src/local-game/field-paint.ts`): yard lines,
  hash marks, and down markers as SVG; the CSS sizes the wrapper
  and styles the play call. Quiet surface, loud numerals.
- Game shell (`src/web-components/game-shell/game-shell.css`):
  scoring pad, clock, and event log around the field.
- Setup screen (`src/web-components/setup-screen/setup-screen.css`):
  rulebook and team selection before kickoff.
- App shell (`src/web-components/app-shell/app-shell.css`): page frame.

Components consume the tokens above as they are wired in; the reserved ones noted above are not yet consumed. A component that needs a colour
value not in `global.css` is a design change: add the token there first.

## Motion

The reduced-motion block in `src/styles/global.css` already collapses
animation and transition durations. Do not add motion that bypasses it.
Watch playback must not loop outside the game shell (see `AGENTS.md`).

## Do and don't

- Do keep down/distance and clock readable before decoration.
- Do not restyle this app like basketball or baseball; shared engine,
  separate look.
- Do not copy token values into components or documents. Reference the
  custom property.
