# Blood identity API (`user-api-blood`)

Side-by-side Blood implementation of the workbench identity API. Served at
`/user-api-v2/`, with its own Postgres database `users_blood` and the same
23-migration schema as `apps/user/api`.

**Pre-alpha warning:** Blood 0.0.24's `std.crypto` and `pkg/jwt` are unaudited.
This service is an experiment behind the gateway; do not move live OAuth
clients to it until the crypto is audited.

## Rules

- All SQL uses bound parameters. No user input is concatenated into statements.
  The only dynamic identifier is the database name in `ensure_database`,
  restricted to `^[a-z][a-z0-9_]*$`.
- ES256 signing is isolated in `src/p256.blood` and `src/jws.blood`. Replace
  those two files when Blood gains an audited P-256 backend; do not change
  callers.
- `std.Map` is not HashDoS-safe. Use `std.SecureMap` for untrusted keys.
- Gateway terminates TLS, applies flood limits and security headers, and sets
  `X-Real-IP` / `X-Request-ID`. Blood listens plain HTTP on port 3000.
- `X-Api-Version: 1` is required on all data routes. Probes and `/oauth/*` are
  unversioned, matching `apps/user/api`.
- JSON stdout logging carries `service: "user-api-blood"`. Never log passwords,
  session tokens, client secrets, or PKCE verifiers.
- Keep the service cloneable: accounts and auth tables only, no product tables.

## Build and verification

Host Linux (WSL2 Ubuntu) has Blood 0.0.24 installed at `~/.blood/bin/blood`
with Clang 18. From the repo root:

- Tests and E2E checks for this service use BloodScript (`.blood` test blocks
  with `blood test`), not `.mjs` / Node scratch scripts.
- `./gradlew buildBlood` runs `blood check`, `blood test`, and
  `blood build -o apps/user/api-blood/build/user-api-blood`.
- Deploy with `./gradlew deploy -Pargs="local user-api-blood"`.
- At boot the service creates `users_blood` if missing and applies `db/migration/V1..V23`
  in order, tracked in `schema_migrations`. `MIGRATIONS_DIR` must be an absolute
  path to the directory holding those files (compose sets `/app/db/migration`).

## Phase status

Implemented: settings, JSON logging, request IDs, CORS, CSRF, cookies, rate
limits (Postgres-backed), Argon2id passwords, lockout, sessions, OAuth2
Authorization Code + PKCE S256, confidential client secrets, ES256 JWT/JWKS,
OIDC discovery, `/oauth/userinfo`, refresh rotation, and `/healthz`,
`/readyz`, `/`, `/csrf`, `/me`, `/register`, `/login`, `/logout`, `/oauth/*`.

Remaining for full parity with `apps/user/api`: TOTP/backup codes, passkeys,
Fediverse login, MCP client registration, `/me/access`, `/me/meta`,
`/admin/app-access`, and the `/external/fediverse/*` routes. The route table
already declares them; their handlers return 401 until implemented.
