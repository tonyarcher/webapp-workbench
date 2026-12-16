# Times Up reader — design

What the `app/` reader UI should look like and feel like. How to
build it lives in `AGENTS.md` in this directory and the repo-root
`AGENTS.md`, and those files win where this one points at a rule.
This file states look and feel only. Scope is the reader UI; the
`api/` service has no look.

## Source of truth for values

Token values live in `src/styles/global.css`. Read them there. Do not
copy hex values or font stacks into this file — a copied value drifts
silently when the stylesheet changes, and nothing fails when it does.

## Look

A reading room, not a dashboard. Three themes — light, dark grey, and
lights-out OLED — over the same layout, so the reader picks the glare
level and the chrome never changes shape. Panels and a sidebar frame
long-form article views; the article text is the loudest thing in
every theme.

## Themes

Defined in `src/styles/global.css`, values there only:

- Light is the default (`:root`, `[data-theme='light']`).
- Dark grey (`[data-theme='dark']`) and lights-out OLED
  (`[data-theme='oled']`) are opt-in themes on the same elements.

A new token is not done until it exists in every theme block. A
missing OLED value silently falls back to the light value on a pure
black background, which is exactly the failure the OLED theme exists
to avoid.

## Token roles

Names only. Values are in `src/styles/global.css`. Every token
below is consumed by component stylesheets in `src/`.

- Surface: `--bg`, `--panel-bg`, `--sidebar-bg`, `--border`,
  `--row-border` — page, panels, sidebar, structural and row
  hairlines.
- Text: `--text`, `--text-muted` — body copy and secondary copy.
  Article body text is `--text`; muted is for metadata, never for
  prose the user came to read.
- Interactive: `--accent`, `--hover`, `--active-bg`,
  `--active-text` — links and actions, hover fill, and the selected
  state. Selected is a pairing: `--active-bg` with `--active-text`.
- Badge: `--badge-bg`, `--badge-text` — counts and tags, as a pair.
- Input: `--input-bg` — form fields on panels.
- State: `--danger` (errors and destructive actions) and
  `--star-color` (saved/starred only). Neither is decorative.
- Type: `--font-family` is a token in `global.css`; body type
  comes from it.

## Components

View stylesheets live beside their elements under
`src/web-components/<view>/<view>.css`. By role:

- Shell and navigation (`src/web-components/app-shell/app-shell.css`
  and the menu/header stylesheets): sidebar, panels, and row
  structure. The layout frame, in every theme.
- Reading views (front page, today, article): panels and muted
  metadata around long-form text. Text contrast wins over chrome.
- Lists and libraries (saved, boards, sources): rows separated by
  `--row-border`, selection by the active pairing.
- Dialogs and palette (shortcuts, command palette): panel surface
  over a dimmed reader, accent reserved for the active option.

Do not enumerate views here; the stylesheet beside each element is
the list. Components consume the tokens above. A component that
needs a colour value not in `global.css` is a design change: add
the token there first, in all three theme blocks.

## Motion

Motion rules come from the repo-root `AGENTS.md`; the global
stylesheet defines the themes, not motion. Reading position is
state: do not animate layout in ways that move the article under
the reader's eyes.

## Do and don't

- Do keep article text at full `--text` contrast in every theme.
- Do treat the three themes as one design: same roles, same
  pairings, different values.
- Do reserve `--star-color` for saved state and `--danger` for
  errors and destructive actions.
- Do not copy token values into components or documents. Reference
  the custom property.
- Do not add a fourth theme without defining every token for it in
  `global.css` first.
