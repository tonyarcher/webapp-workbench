# MCP federation: one gateway or one server per API?

Decision record for [#674](https://github.com/tonyarcher/webapp-workbench/issues/674).
Status: **keep per-API MCP**; revisit when a listed trigger fires.

## Today

- `times-up-api` is the only API that exposes MCP. It serves the Spring AI
  MODERN transport at `/mcp` (replaced by the Blood API in `apps/times-up/api-blood/`),
  reached through the gateway at `/times-up/api/mcp`.
- The gateway (`deploy/nginx/default.conf.template`) is a plain HTTP reverse
  proxy. It routes prefixes to services and knows nothing about MCP.
- An MCP client (OpenCode, an agent, a script) configures one server entry per
  API: URL, headers, and a short name. Tool names are namespaced by that name.
- Adding an API means adding a gateway location and a client entry. Removing one
  means removing both.

There is no aggregation layer and no single catalog of fleet tools.

## Options

### A. Status quo: per-API MCP servers (chosen)

Each API owns its MCP surface, auth, and tool schema. Clients fan out.

- **Auth:** each API validates its own Bearer JWT (audience `times-up`, etc.)
  and `X-Api-Version`. No new component sees a token.
- **Collisions:** solved in the client by server-name namespacing.
- **Dynamic add/remove:** one client config entry; `opencode mcp add/remove`
  reloads live.
- **Failure isolation:** perfect. A down API breaks only its tools.
- **Latency:** one hop per call, no extra proxy.
- **Cost:** per-client configuration grows with the number of MCP APIs.

### B. MCP aggregator in front of the APIs

A small service (our code or a proxy) discovers APIs, lists their tools under
one endpoint, and forwards calls.

- **Auth:** the hard part. Either the aggregator forwards the caller's token
  untouched (then it must never log or store it, and every API must accept the
  same audience), or it exchanges tokens (a credential store, which the identity
  rules here forbid putting product data into). Passthrough is the only shape
  that fits.
- **Collisions:** the aggregator must namespace (`times-up__search`) and keep
  the mapping stable.
- **Dynamic add/remove:** needs discovery. `apps.json` names apps and services,
  but a service may be down or not speak MCP, so the aggregator also needs a
  capability probe and a cache. A stale catalog that advertises tools for a
  dead API is worse than no catalog.
- **Failure isolation:** a hung child must not hang the catalog; needs per-call
  timeouts (the S3 publish hang is the local lesson).
- **Latency:** one extra hop, plus a connection per API.
- **Security:** one more process holding caller tokens in memory, and one more
  place to get authorization filtering wrong (a caller must not see tools from
  an API it cannot reach).

### C. Off-the-shelf MCP proxy/gateway

Same shape as B with someone else's code.

- Saves the aggregator's implementation, but still needs the auth decision,
  discovery source, and per-API health handling.
- Adds an external dependency and its release cadence to the critical path.
- Worth re-evaluating if a maintained proxy ships exactly the passthrough,
  namespacing, and health behavior we would write.

## Comparison

| Criterion          | A per-API       | B aggregator              | C proxy                   |
| ------------------ | --------------- | ------------------------- | ------------------------- |
| Auth exposure      | none added      | token in another process  | token in third-party code |
| Tool collisions    | client names    | must implement            | depends on product        |
| Dynamic add/remove | client entry    | discovery + probe + cache | depends on product        |
| Failure isolation  | perfect         | must implement            | depends on product        |
| Latency            | one hop         | +1 hop                    | +1 hop                    |
| Client config cost | grows with APIs | flat                      | flat                      |
| Our code to own    | none            | aggregator + tests        | config + integration      |

## Recommendation

Keep A. The fleet has one MCP API today and flat client config cost is not yet
a real pain. B's only real win is a single endpoint and catalog, paid for with a
new token-holding process and discovery complexity that A avoids entirely.

Revisit when any of these is true:

- Three or more APIs expose MCP and clients regularly miss one.
- A client cannot configure multiple MCP servers (or per-server headers).
- We need a single catalog for discovery or docs that clients cannot build.

## If we build B later

Keep it boring and passthrough:

1. Do not probe for MCP unauthenticated: APIs that authenticate every
   route answer `401` for any unknown path too, so it cannot distinguish an
   MCP endpoint from a non-MCP one. Source candidates from an explicit
   capability declaration instead (an `apps.json` field or a short config
   list of MCP-capable apps). Validate lazily on the first authenticated
   call: run `initialize` with the caller's token, cache the healthy
   endpoint with a short TTL, and on failure return a per-app error and back
   off briefly.
2. Namespace tools as `<app>__<tool>`; never rewrite tool schemas.
3. Forward the caller's `Authorization`, `X-Api-Version`, and body unchanged;
   store and log nothing. Per-call timeout and a bounded concurrency pool.
4. Filter the catalog by the caller's own access check before listing.
5. Tests: discovery with a down API, collision naming, token passthrough, and
   a hung child that times out instead of hanging the catalog.
