# Times Up

Times Up is a private feed reader and daily briefing app. The `app/` half is a Vite + vanilla TypeScript UI. The `api-blood/` half is a Blood JSON API; `jobs-blood/` is the separate jobs runner. `AGENTS.md` has the product rules; `app/AGENTS.md` and `api-blood/AGENTS.md` have the half-specific rules.

- `OVERVIEW.md` explains the product, architecture, data flows, and operations.
- `FEATURES.md` records shipped features and partial-feature follow-ups.
- `PORTABLE_INTERESTS.md` documents the interest archive/report schema.
- `DB_SCALE_PLAN.md` records the storage rule, measurements, and scale triggers.
- `MOONSHOT.md` and `VIEW_PLAN.md` link to the GitHub backlog.

## Core rules

- Readers sign in through `user-api` (OAuth2 Code + PKCE). There is no anonymous access, and the API identifies a user from the JWT `sub`.
- The API owns the feed pool: one row per URL, fetched once. Per-user reading state lives in subscriptions and folders, not in a per-reader fetch.
- Article text is a one-time input. Extractors learn topic keys and evidence into their own tables; no feature re-reads a body or full excerpt at request time.
- Bodies and full excerpts live in the object store when configured and are fetched only when a reader opens an article.
- The poller and every extractor stop on application dispose.

## Views

Read the route table in `app/src/router.ts`; the sidebar is the navigation. The app includes capped Today sections, a learned Interesting view, generated Frontpage editions, three-tier Brief, full-text search with operators and saved searches, keyword alerts, Feed health, boards, saved-for-later, focus sessions, catch-me-up, listen queue, coverage balance, and an installable PWA shell.

Article rows show a one-line heads-up cue from learned metadata (unread, worthy/interest, cluster growth/label, affinity). The list sort control includes `Need`, which ranks by a deterministic blend of those signals and recency decay over the newest 400 in-scope articles.

The API exposes versioned data routes. `/healthz`, `/readyz`, and the root discovery endpoint stay unversioned.

## Help and exports

Press `?` in the list or in the open article for the in-app help dialog. Organize offers OPML, a versioned JSON archive, and a line-separated text mirror. Import accepts OPML, library archives, Google News lists, and portable interest reports.

## MCP client setup

Times Up exposes its library to MCP clients (OpenCode, Claude Code, and similar) over one remote HTTP endpoint:

- URL: `POST <origin>/times-up/api/mcp` (the gateway prefix is `/times-up/api`; the endpoint itself is `/mcp`).
- Required headers: `Authorization: Bearer <mcp token>`, `X-Api-Version: 1`, and `Accept: application/json, text/event-stream`. Modern clients send the protocol headers (`Mcp-Method`, `MCP-Protocol-Version: 2026-07-28`) and the `_meta` protocol/capabilities body fields automatically.

### Issue and revoke tokens

Open Times Up Settings, section **AI connections**. Issue a client with a label and copy the token; it is shown once. Tokens are short-lived JWTs (15 minutes), so issue a fresh one when calls start returning 401.

The same operations exist on user-api for scripts:

- Issue: `POST <origin>/user-api/oauth/mcp/clients` with `{"label":"..."}` (session cookie, CSRF token, and `X-Api-Version: 1` required).
- List: `GET <origin>/user-api/oauth/mcp/clients`.
- Revoke: `DELETE <origin>/user-api/oauth/mcp/clients/<id>`.
- Write consent: `PATCH <origin>/user-api/oauth/mcp/clients/<id>/consent` with `{"enabled":true}` (the AI connections screen has the same toggle).

### OpenCode snippet

```json
{
    "mcp": {
        "times-up": {
            "type": "remote",
            "url": "https://thinkpad.lan/times-up/api/mcp",
            "headers": {
                "Authorization": "Bearer <paste-token-here>",
                "X-Api-Version": "1"
            },
            "enabled": true
        }
    }
}
```

Replace the host with your deployment origin. Do not commit a real token.

### Read-only by default

Issued tokens are read-only. Write tools (`star_article`, `save_for_later`, `add_to_board`, `approve_source_candidate`, `skip_source_candidate`, `publish_newspaper`) return 403 until you enable write consent for that client. Even then, each write call needs an explicit `confirm` argument equal to the tool name, or an elicitation approval in clients that support it.

Call `tools/list` for the live catalog (24 tools: library, articles, interests, writes, clusters, entities, and newspaper editions).

### Troubleshooting

- `401`: token missing or expired. Issue a fresh token.
- `403 Invalid Origin header`: the request `Origin`/`Host` does not match the deployment public origin. Call the server through its public origin, not a container or tunnel hostname.
- `404 {"error":"not found"}`: missing or wrong `X-Api-Version` header.

## Run

Use `npm run build:blood && npm run build && npm run deploy` for both halves. Dev and test scripts live in each half's `package.json`; the API's canonical check is `blood check && blood test && blood lint`, not npm.
