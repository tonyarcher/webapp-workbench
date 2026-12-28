# Blood shared API library (`blood_api_lib`)

Headless Blood library for shared non-domain API infrastructure across the
workbench Blood services. Consumed via `apps/workspace.blood` and a `.Path`
dependency in each service's `package.blood`.

- `src/common.blood` — JSON escaping/parsing, request IDs, CORS, tokens,
  constant-time token compare, JSON stdout logging, error envelope.
- `src/db.blood` — database name validation, `ensure_database`, advisory-locked
  transactional `migrate` with Flyway-ledger adoption, `ready`, shared atomic
  rate limiter.
- `src/jwt.blood` — ES256 Bearer JWT verification against JWKS with `kid`
  selection, issuer/audience/expiry/UUID subject checks.

Keep service-specific domain rules, route definitions, and settings in the
consuming app, not here. Write tests in BloodScript (`blood test`).
