# Basketball — design

What this app should look like and feel like. How to build it lives in
`AGENTS.md` in this directory and the repo-root `AGENTS.md`, and those
files win where this one points at a rule. This file states look and feel
only.

## Source of truth for values

Token values live in `src/styles/global.css`. Read them there. Do not copy
hex values or font stacks into this file — a copied value drifts silently
when the stylesheet changes, and nothing fails when it does.

## Look

The visual bar is ESPN broadcast chrome: a scorebug over a hardwood court
(see "Visual bar" in `AGENTS.md`). Dark arena background, one bright accent
identity per team, score and clock readable at a glance. This is not
football's pad look and not baseball's red skin.

## Token roles

Names only. Values are in `src/styles/global.css`.

- Surface: `--bg`, `--line` — page and hairline. `--bg-raise` (raised panel)
  is declared but not yet consumed by any component.
- Text: `--text`, `--text-soft` — primary and secondary copy on dark.
- Brand accent: `--gold` and `--gold-glow` — the broadcast highlight.
  Use for emphasis, not body text.
- Court: `--wood`, `--wood-dark`, `--paint` — reserved for the floor
  and painted key. Not yet wired: `court.ts` hardcodes its SVG floor and
  lane colours today, so these tokens describe intent, not live styling.
- Teams: `--home`, `--away` — one reserved colour per side. Do not reuse
  a team colour for unrelated state.
- Outcome: `--make`, `--miss`, `--shot-red` — shot result. `--danger`
  is the destructive-state token. Outcome colours carry meaning; do not
  decorate with them. (`--make`, `--miss`, and `--danger` are declared
  but not yet consumed by any component.)
- Type: the body font stack and `color-scheme` are set in
  `src/styles/global.css`.

## Components

- Scorebug (`src/web-components/scorebug/scorebug.css`): the broadcast
  overlay — team stripe, name, score, period, clock. Score numerals are
  the largest type on screen.
- Court (`src/web-components/court/court.ts`, styled by
  `src/web-components/court/court.css`): the floor and markings are SVG
  built in `court.ts`; the CSS only sizes the SVG, shadows it, and styles
  the hint. Keep the court quiet so the score stays loud.
- Game shell (`src/web-components/game-shell/game-shell.css`): scoring
  pad, event log, and overlays around the court.
- Setup screen (`src/web-components/setup-screen/setup-screen.css`):
  rulebook and roster selection before a game starts.

New component colours go in `global.css` first, then get consumed by
reference. Known exception: the court SVG in `court.ts` hardcodes its
floor and lane colours instead of reading `--wood` / `--paint`. Closing
that gap is a code change, not a doc change.

## Motion

The reduced-motion block in `src/styles/global.css` already collapses
animation and transition durations. Do not add motion that bypasses it.
Score changes are state, not spectacle: confirm by changing the number,
not by animating the bug.

## Do and don't

- Do keep score, clock, and period scannable before anything else.
- Do reserve `--home` / `--away` for the two teams on court.
- Do not introduce a second accent colour alongside `--gold`.
- Do not copy token values into components or documents. Reference the
  custom property. (The court SVG is the standing exception, above.)
- Do not style this app like `apps/football` or `apps/baseball`. The
  three scorekeeping apps share an engine pattern, not a look.
