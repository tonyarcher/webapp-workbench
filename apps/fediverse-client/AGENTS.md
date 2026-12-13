# fediverse-client

Headless fediverse client library for workbench apps. First backend: the
Mastodon API (spoken by Mastodon, Pleroma, Akkoma, GoToSocial, and other
Mastodon-compatible servers). Lemmy/PieFed backends may join later;
Eightball's Lemmy/PieFed legs stay in that app until a second consumer
actually needs them here.

## Rules

- Pure services only: no DOM, no storage, no navigation. Consumers own
  IndexedDB, sessionStorage pending state, and opening authorize URLs.
- No passwords anywhere. OAuth tokens and client secrets never appear in
  error messages or logs.
- Target the Mastodon API surface generically per instance host. Do not
  assume mastodon.social behavior where the API leaves room.
- Source-only package (exports `src/index.ts`, like `user-client`); there
  is no build step.
