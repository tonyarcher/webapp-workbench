# Accounts page — design

What the `app/` accounts landing page should look like and feel like.
How to build it lives in `AGENTS.md` in this directory and the
repo-root `AGENTS.md`, and those files win where this one points at
a rule. This file states look and feel only.

Scope: the `app/` UI only (register, login, TOTP, passkeys, served at
`/auth/`). The shared `umbrella/` launcher, the headless `client/`,
and the `api/` service are out of scope and have their own rules.

## Source of truth for values

Token values live in `src/styles/global.css`. Read them there. Do not
copy hex values or font stacks into this file — a copied value drifts
silently when the stylesheet changes, and nothing fails when it does.

## Look

One job per screen: sign-in and enrolment forms for an identity
service every other app trusts. Calm, dark, single-accent. The form is
the page; there is no marketing surface to decorate. Nothing here may
look like a product pitch, because this page is borrowed trust for
`times-up`, `stock-game`, and the rest of the gateway.

## Token roles

Names only. Values are in `src/styles/global.css`.

- Surface: `--bg`, `--surface`, `--border` — page, form panel,
  hairline. `--surface-hover` is declared but not yet consumed by any
  component; treat it as reserved for hover states.
- Text: `--text`, `--text-soft` — primary and secondary copy.
  `--text-dim` is declared but not yet consumed; reserved for
  tertiary copy.
- Accent: `--accent` with `--accent-soft` — the single brand accent
  and its tinted fill. `--on-accent` (text on the accent) is declared
  but not yet consumed; when a filled accent button lands, its label
  colour is `--on-accent`, not a new value.
- Error: `--danger` — form errors and destructive state only.
- Type: the body font stack and `color-scheme` are set in
  `src/styles/global.css`.

## Components

- App shell (`src/web-components/app-shell/app-shell.css`): page
  frame and layout. Quiet by design.
- Login form (`src/web-components/login-form/login-form.css`) and
  TOTP form (`src/web-components/totp-form/totp-form.css`): one
  column, one primary action, errors in `--danger` next to the field
  they describe.

Components consume the tokens above. A component that needs a colour
value not in `global.css` is a design change: add the token there
first.

## Motion

The reduced-motion block in `src/styles/global.css` already
collapses animation and transition durations. Do not add motion that
bypasses it. Auth screens get no entrance choreography; a person
mid-login needs the form, not a reveal.

## Do and don't

- Do keep one accent. `--accent` is the whole brand statement here.
- Do reserve `--danger` for errors the user must act on.
- Do not add illustration, gradients, or a second accent to make the
  page feel designed. It should feel trustworthy.
- Do not copy token values into components or documents. Reference
  the custom property.
- Do not restyle the gateway umbrella launcher from here; it is
  gateway-wide UI with its own home in `apps/user/umbrella`.
