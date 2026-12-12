# AGENTS.md

Standalone identity provider (IdP). OAuth2 Authorization Code + PKCE, JWKS,
JWT, passkeys, TOTP, passwords.

**This service must stay cloneable to another repo.** It stores accounts and
auth only — never fitness, RSS, radio, or any other product's tables. Other apps
are HTTP clients of it, not tables inside it. Register those apps as OAuth
clients in `oauth_clients` and `oauth_redirect_uris` (and later, scopes), not in
Kotlin.

## Rules

- **Do not invent OAuth.** Use what the framework gives you.
- MCP client registration is auth data and belongs here: `/oauth/mcp/clients`
  issues a short-lived signed JWT with `mcp_client_id` and `mcp_writes` claims.
  Resource servers validate it with JWKS; they do not store credentials or call
  back to identity on every request.
- **Do not invent a hasher.** Passwords are Argon2id via password4j.
- `domain/` is pure Kotlin — usernames, password rules, lockout, tokens, return
  paths. No Spring types and no `@Entity` there.
- Prefer Jakarta EE APIs over Spring equivalents wherever a Jakarta analog exists (
  `jakarta.persistence`, Bean Validation, transactions); Spring types only where none exists.
- `persist/` holds `@Entity` rows and their `JpaRepository` stores. Keep the
  boundary: a rule belongs in `domain/`, a query belongs in `persist/`.
- Session cookie `wb_session` is HttpOnly, SameSite=Lax, Path=/, and `Secure`
  only when `COOKIE_SECURE=true` — the HTTP gateway is not Secure, so forcing it
  breaks local and LAN use.
- The attempt limiter is **Postgres-backed** (`rate_limit_buckets`), not a
  `ConcurrentHashMap`. A per-replica counter silently multiplies the limit by
  the replica count, so two containers would allow twice the attempts before
  blocking. The increment and the window reset must stay in one statement, or
  two replicas interleave a read and a write and each allow a request.
- CSRF is the `wb_csrf` cookie plus an `X-CSRF-Token` header on POSTs (and on
  mutating methods under `/admin/`), enforced by a Spring Security filter
  chain. Do not bypass the chain per route.
- Fediverse sign-in is a login connection, not a second issuer: the instance is
  validated once per sign-in and forgotten. Identity is keyed on
  `(host, remote_account_id)` in `fediverse_identities`; never store a fediverse
  token, and never link by username alone.
- JSON stdout logs carry `service` = `user-api`. **Never log a password or a
  session token.**
- Per-app access is data, not code: `app_access` rows (user, app, role) answer
  "may this user use this app" through `GET /me/access?app=...` and are managed
  through `/admin/app-access`, which itself requires the `admin` role on the
  `user-web` app. New apps add grant rows, never endpoints.
- Detekt floors live in the repo-root `detekt.yml`, shared by every API
  module (copy it along when cloning this service out). Line length is
  deliberately not one of
  them: ktlint owns 120 from `.editorconfig`, and detekt's `MaxLineLength` is
  inactive so the two cannot disagree. Split a method rather than suppress.

## Build

Compiles on the **host JDK**; the deploy copies the boot jar into a **JRE**
image. Do not run Gradle inside Docker, and do not use a JDK base image at
runtime.

## Verification

- Changes to usernames, passwords, lockout, tokens, return paths, or the hasher
  need unit tests.
- HTTP routes need `@WebMvcTest` assertions with fakes, not Postgres. Cover CSRF,
  register, login, me, and logout.
- The rate limiter's slice test needs Postgres and is excluded unless you pass
  `-Pintegration`, which starts a throwaway container. Run it when you touch
  `JpaRateLimitStore` or its repository. No in-process database can stand in: the
  test exists for the single `ON CONFLICT ... DO UPDATE ... RETURNING`, and H2
  rejects that statement.
