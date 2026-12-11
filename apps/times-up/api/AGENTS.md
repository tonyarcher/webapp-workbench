# AGENTS.md

Times Up **API microservice**. Own process, own image, own database. The UI lives in
`apps/times-up/app`. Identity is `user-api` (JWT `sub`); every reader signs in and
there are no anonymous users.

Do not put Times Up tables in `user-api`. Do not add Node `pg` here.

## Rules

- The API is organised in **vertical feature slices**, not technical layers.
  Each slice under `timesupapi/` owns its controller, service, entities, repos, and
  DTOs; cross-cutting infrastructure lives in `timesupapi/platform/`. Keep files
  small and focused — one class per file, short functions. Do not reintroduce
  shared technical layers named for web, persist, or domain.
- `@Entity` plus `JpaRepository` for tables. Do not write JDBC DAOs.
- **Every `*_id` column that references a row in this database must be a real
  foreign key in the same Flyway migration** (`REFERENCES <table> (id) ON
  DELETE CASCADE` for owned rows, `SET NULL` for optional links), with the
  same SQL type as the target primary key (`uuid` for `boards.id`, never
  `varchar`). A plain `@Column` UUID/String field creates no FK, and
  `ddl-auto: validate` does not check FKs — that gap is why V30–V67 shipped
  reference columns with no constraint. Validate client-supplied ids in the
  service (`404` when missing or not owned) before insert; let the FK be the
  backstop, not the error the user sees. The only exceptions are documented
  snapshots (`saved_articles`, `board_entries`, `board_evidence_pins`) and the
  polymorphic `saved_searches.scope_id` — name the exception in the migration
  comment and the entity KDoc when you use one.
- Prefer Jakarta EE APIs over Spring equivalents wherever a Jakarta analog exists; use Spring types only where no Jakarta analog exists (DI, scheduling, Security, Spring MVC) or Spring Data repositories, which sit on JPA.
- **Feeds are one global pool: one row per URL, fetched once.** Per-user reading
  state lives in subscriptions, folders, states, and affinity — do not
  re-fetch per reader.
- **The poller must stop on application dispose.** It is a Spring `@Scheduled` or
  `SmartLifecycle` bean, and a leaked poller fetches against a closed context.
- Auth is an OAuth2 resource server over JWKS; users provision from the JWT
  `sub`. There is no anonymous path.
- `DATABASE_URL` is required for data routes.
- Flyway `baselineOnMigrate` records the Node-era `rss` schema. **Do not wipe
  `pgdata`** — that is the only copy of the data.

## Contract

- Errors use the envelope `{error: string}` (see `ErrorAdvice.kt`).
- `GET /opml` returns `text/xml`, not JSON.
- `Authorization: Bearer <user-api JWT>` is required on everything except
  `/healthz`, `/readyz`, and the root discovery endpoint at `/`; a missing token
  answers `401 {"error":"unauthorized"}`.
- Data routes require `X-Api-Version: 1`. The probes stay unversioned.
- `GET /reading/{slug}` is the one unauthenticated, unversioned data exemption besides the probes and shared-board reads: the slug's token is the capability (hashed at rest), and revocation stays authenticated and versioned (`DELETE /reading-page/{slug}`).
- `GET` and `POST /websub/callback/{feedId}` are unauthenticated, unversioned hub callbacks: the per-feed `token` query param plus the `X-Hub-Signature` HMAC are the capability, verified against the stored subscription secret.
- `POST /newsletter/inbound/{token}` is an unauthenticated, unversioned email-receive surface: the per-user token in the path is the capability (SHA-256 hashed at rest, rotatable/revocable from settings, never logged). It accepts provider JSON webhooks (`application/json`) or raw RFC822 (`message/rfc822`/`text/plain`); mail is MIME-parsed, sanitized, size-capped (2 MB body, 500-char subject), and rate-limited to 30/hour/token. New senders are double-opt-in: their articles land in an unsubscribed synthetic `newsletter:<email>` feed and stay invisible until the user approves the sender in settings; blocked senders are dropped. Management (`/newsletter/address`, `/newsletter/senders`) is authenticated and versioned like other data routes.
- CORS is off unless `CORS_ALLOWED_ORIGINS` names origins; the Bearer-JWT API
  never sets `allowCredentials` (see `CorsConfig.kt`).

## MCP (G6)

- `POST /mcp` is the one transport: JSON-RPC 2.0 over Spring MVC, JSON
  responses, no SSE. It requires `X-Api-Version: 1` and the normal
  `Authorization: Bearer` JWT, validated by the existing JWKS filter chain.
  `McpPrincipalService` accepts only tokens carrying an `mcp_client_id` claim;
  a browser access token cannot call MCP.
- Client registration, consent and revocation live in `user-api` at
  `/oauth/mcp/clients`. It issues a short-lived signed JWT with `sub` = user id,
  `aud` = `times-up`, plus `mcp_client_id` and `mcp_writes` claims. times-up-api
  makes no runtime call to identity; revocation is bounded by the token TTL.
- Read tools are always available: list feeds/folders, search, open summary,
  fetch body, quote highlights. Write tools are advertised only when the token
  carries `mcp_writes=true`, and each call needs a `confirm` argument equal to
  the tool name. No arbitrary SQL, URL fetch, or payload-bearing log line.
- times-up-api stores no MCP credential and needs no extra deploy secret.

## Verification

- Domain logic (ranking, cursors, SSRF, sanitising, feed parsing) needs unit tests.
- HTTP routes need MockMvc or slice tests.
- Any poller change needs a test that it stops on dispose.
