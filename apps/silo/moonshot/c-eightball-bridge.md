# C. Quiet feedback loop with Eightball

Part of the [Silo moonshot](../MOONSHOT.md). Container: #641.

Silo earns its place through Eightball's Wire, but the bridge must stay quiet:
no post mirror, no tracking log, no second place to edit interests. This theme
ties the moonshot to Eightball with the smallest possible write path. Eightball
keeps its fediverse data locally, reads the bounded context and slim picks,
sends only opt-in coarse feedback keyed by interest, and never leaks a service
token into the browser.

## C1. Opt-in coarsened feedback from Eightball

Tracked as #651.

- **Why.** Reader actions in Eightball could improve the broker, but sending
  every expansion or dismissal would turn a low-noise broker into a tracking
  log. Only deliberate, coarse feedback should cross.
- **What.** Define a tiny feedback contract: short action codes (for example
  `more_like_this`, `less_like_this`, `mute_topic`) keyed by interest key
  only, with an optional client batch id for idempotency. No post titles, URLs,
  authors, or bodies. Eightball sends only when the reader turns on an explicit
  "improve picks" setting; default off. The companion clamps batches; Silo
  upserts B2 aggregates.
- **Half.** `api`, `companion`, and `eightball`.
- **Effort.** `M`.
- **First test.** Eightball smoke test proves no request is made while the
  setting is off; companion MockMvc rejects extra fields; Silo aggregate upsert
  is idempotent.

## C2. Companion bridge writes feedback only

Tracked as #653.

- **Why.** The browser must never hold `SILO_TOKEN`. Eightball's companion
  API already validates the user JWT and keeps server secrets, so it is the
  right bridge for the tiny feedback write. It should not become an ingestion
  path for fediverse posts.
- **What.** Give `eightball-api` `SILO_BASE_URL` and `SILO_TOKEN` from the
  untracked `deploy/.env`. Add a user-JWT-scoped `/api/v1/silo/feedback`
  endpoint that whitelists fields, clamps batches, and forwards to Silo's
  internal feedback endpoint. Advertise capability `silo-feedback`; absent
  config disables it cleanly. Explicitly no item push, no library ingestion, no
  fediverse metadata mirroring. Update compose and docs.
- **Half.** `companion`, `deploy`, and `eightball`.
- **Effort.** `M`.
- **First test.** MockMvc covers JWT requirement, field whitelist, and
  absent-config disabled feature; smoke test proxies a fake Silo and proves no
  secret leaks into errors.

## C3. Local mutes stay local, context is read-only

Tracked as #654.

- **Why.** Eightball local mutes and hides belong to the device. Copying them
  into Silo would store noise and blur who edits interests. Times Up remains
  the editor; Eightball only reads context and optionally sends coarse feedback.
- **What.** Write the symmetry matrix: Times Up mutes flow through the context
  to Eightball veto; Eightball local mutes and hides never leave the browser;
  optional coarse feedback only appends to B2 aggregates and never rewrites
  interest nodes or mutes. Keep Times Up as editor. Add tests and docs pinning
  the boundary.
- **Half.** `api`, `eightball`, and docs.
- **Effort.** `S`.
- **First test.** Eightball smoke tests prove a local mute makes no Silo
  request and a context publish preserves mutes; Silo tests prove feedback
  cannot modify nodes or mutes.

## C4. Wire reads slim context and picks only

Tracked as #655.

- **Why.** The Wire is where readers see Silo work. The moonshot pays off only
  if Eightball consumes the slim picks, reasons, and bounded context Silo
  already serves, adding zero new server storage.
- **What.** Wire uses the slim pick shape with reason chips and the bounded
  interest context; cache keys include context revision or builtAt. Keep local
  story chain, mix sliders, fresh salt, 3-page brake, and local/aggregated
  fallback. No new Silo endpoints for hands, clusters, or search in this
  moonshot. Document which Wire behaviors are Silo-driven.
- **Half.** `eightball`.
- **Effort.** `S`.
- **First test.** Wire DOM tests with fixture picks/context render reason chips
  and refetch when revision changes; existing Wire smoke tests stay green with
  Silo down.
