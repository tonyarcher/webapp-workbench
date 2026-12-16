# Baseball scorekeeping — design

What this app should look like and feel like. How to build it lives in
`AGENTS.md` in this directory and the repo-root `AGENTS.md`, and those
files win where this one points at a rule. This file states look and feel
only.
Scope: the `baseball-tracker` UI (widgets and app shells). The token stylesheet is `styles/styles.css`, imported by `src/index.css`.

## Source of truth for values

Token values live in `styles/styles.css`. Read them there. Do not copy
hex values or font stacks into this file — a copied value drifts silently
when the stylesheet changes, and nothing fails when it does.

## Look

Grand Slam broadcast chrome: dark glass surfaces, red as the brand
accent, green/yellow/blue reserved for game state. The scorebook and
scoreboard widgets are the product; shells frame them quietly.
Other scorekeeping apps must not borrow this red skin (see
`apps/basketball/AGENTS.md`).

## Token roles

Names only. Values are in `styles/styles.css`.

- Surface: `--bg-dark`, `--bg-surface`, `--bg-card`, `--scoreboard-bg` —
  page, translucent surfaces, card, scoreboard. Of these, only
  `--bg-card` is consumed today; the other three are declared but not
  yet consumed by any component or the global stylesheet itself.
- Border: `--border-color`, `--border-active` — quiet and active
  hairlines.
- Text: `--text-primary`, `--text-secondary`.
- Brand: `--accent-red` with `--accent-red-glow` — the red skin:
  borders and glows. Team colours are not this token: the scoreboard
  sets `--team` from game data (`primaryColor`, gold by default).
  `--accent-red-strong` is the darker
  readable variant for backgrounds behind white text (white on
  `--accent-red` is under the 4.5:1 floor; the reason is recorded
  beside the token in `styles/styles.css`). Never put white text on
  `--accent-red` itself.
- State: `--accent-green` / `--accent-green-glow` (positive),
  `--accent-yellow` (caution/highlight). `--accent-blue` is declared
  but not yet consumed; reserved, not a second brand accent.
- Effect: `--glass-blur` — backdrop blur for glass cards.
- Type: the font stack is set in `styles/styles.css`.

## Components

- Scoreboard widget (`src/widgets/scoreboard/baseball-scoreboard.css`):
  the at-a-glance score. Loudest type in the app.
- Scorebook widgets (`src/widgets/scorebook/`): the grid and defence
  diagram. Here the grid is the interface; chrome stays out.
- Scoring widgets (`src/widgets/scoring/`): action grid, scorer tab,
  matchup card, controls. Buttons use `--accent-red-strong` where
  white text sits on red.
- Widget CSS is installed by the components themselves
  (`CSSStyleSheet.replaceSync`, `:host` in `static styles`); the
  global stylesheet carries tokens, reset, layout, and shared
  utilities only.

## Motion

Motion rules come from the repo-root `AGENTS.md`. Scorekeeping state
changes are numbers changing, not animation cues.

## Do and don't

- Do keep scoreboard/scorebook numerals the loudest thing on screen.
- Do use `--accent-red-strong`, never `--accent-red`, behind white text.
- Do not copy token values into components or documents. Reference the
  custom property.
- Do not borrow the red skin for football or basketball; each
  scorekeeping app has its own look.
