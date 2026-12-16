# Coldwater — design

What this app should look like and feel like. How to build it lives in
`AGENTS.md` in this directory and the repo-root `AGENTS.md`, and those
files win where this one points at a rule. This file states look and feel
only.
Scope: the game UI (`src/web-components/`). This is an original-work
clone of the 1986 MECC lesson; the look is deep-lake, original art.

## Source of truth for values

Token values live in `src/styles/global.css`. Read them there. Do not copy
hex values or font stacks into this file — a copied value drifts silently
when the stylesheet changes, and nothing fails when it does.

## Look

Underwater at depth: near-black blue-green water, one bright
aquatic accent, raised surfaces like light through the surface.
The lake is one screen. Fish art is inline SVG drawn for this app,
decorative and `aria-hidden`; the animal's name always appears in
text (see `AGENTS.md`).

## Token roles

Names only. Values are in `src/styles/global.css`. Every token below
is consumed somewhere in `src/` (for `--bg`, only by `global.css` itself).

- Surface: `--bg`, `--bg-deep`, `--surface`, `--surface-raised` —
  water, deepest water, panel, raised panel.
- Border: `--border`, `--border-strong`.
- Text: `--text`, `--text-soft`, `--text-dim`.
- Accent: `--accent` with `--accent-soft` and `--on-accent` —
  primary actions and highlights. Text on the accent uses
  `--on-accent`.
- Outcome: `--good`, `--warn`, `--danger` — encounter results.
  `--info` is the neutral information colour. Outcome colours carry
  meaning; do not decorate with them.

## Components

- App shell (`src/web-components/app-shell/app-shell.css`): lake
  frame and layout.
- Game screen (`src/web-components/game-screen/game-screen.css`):
  the one-screen lake, clue, and choices.
- Field guide (`src/web-components/field-guide/field-guide.css`):
  practice-mode reference. Names visible here; hidden in points mode
  on the game screen (the identification challenge, per `AGENTS.md`).
- Start screen (`src/web-components/start-screen/start-screen.css`).
- Fish art (`src/web-components/fish-art/fish-art.css`): decorative
  SVG beside the animal's name in text.

Components consume the tokens above. A component that needs a colour
value not in `global.css` is a design change: add the token there first.

## Motion

The reduced-motion block in `src/styles/global.css` already collapses
animation and transition durations. Do not add motion that bypasses it.

## Do and don't

- Do keep the clue and choices the clearest text on the game screen.
- Do reserve `--good`/`--warn`/`--danger` for encounter outcomes.
- Do not copy token values into components or documents. Reference the
  custom property.
- Do not reproduce original MECC art, screenshots, or text. Original
  work only (see `AGENTS.md`).
