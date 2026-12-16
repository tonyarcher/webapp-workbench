# Vertical Scroll Component — design

What this app should look like and feel like. How to build it lives in
`AGENTS.md` in this directory and the repo-root `AGENTS.md`, and those
files win where this one points at a rule. This file states look and feel
only.
Scope: only this shared scroller primitive. It has no palette of its own: the host app's tokens are the look, and this file is the contract for which tokens it reads.

## Source of truth for values

Token values live in the host app's own global stylesheet. This
package declares none. Read host values there. Do not copy
hex values or font stacks into this file — a copied value drifts silently
when the stylesheet changes, and nothing fails when it does.

## Token contract

This package declares no tokens. Styles in `src/scroll/` and
`src/media/` read custom properties from the host. Most have no
fallback: a host that does not define them gets invalid-at-computed-
value declarations, not a styled scroller.

- Read without fallback (host must define): `--bg`, `--surface`,
  `--surface-hover`, `--text`, `--text-soft`, `--text-dim`, `--border`,
  `--accent`.
- Read with fallbacks:
  `--focus-ring` (keyboard focus outline), `--accent-strong`
  (falls back to `--accent`), `--slide-meta-left` (slide meta
  inset, falls back to a fixed offset).

Only `--focus-ring` and `--slide-meta-left` degrade gracefully on a
bare host; `--accent-strong` falls back to `--accent`, so it still
needs a host that defines `--accent`.
A host that wants its brand here defines the tokens in
its own global stylesheet — never restyle this package per app.

## Look

Invisible until used: slides fill the viewport edge to edge, media
carries the colour, chrome (counters, captions, shimmer) stays in
host neutrals. The skeleton shimmer uses `--surface`/`--surface-hover`.

## Components

- Scroll viewport and slide (`src/scroll/scroll-viewport.css`,
  `src/scroll/scroll-slide.css`): snap scrolling, slide meta, focus
  ring from `--focus-ring`.
- Media (`src/media/media-image.css`, `src/media/media-video.css`,
  `src/media/media-text.css`): image/video/text slides, embeds.
  Text slides are the only place `--accent-strong` is read.

## Motion

Scroll-snap is the interaction. Motion rules come from the
repo-root `AGENTS.md`; do not add animation that fights snap
position or a consumer's saved scroll state.

## Do and don't

- Do keep this package palette-free; host tokens in, fallbacks out.
- Do add new optional tokens only with a fallback, so existing hosts
  keep rendering unchanged.
- Do not absorb app screens, feeds, or account UI here (see
  `AGENTS.md`).
