# AGENTS.md

Times Up product: reader UI (`app`) plus Blood JSON API (`api-blood`) and jobs runner (`jobs-blood`). Root
`AGENTS.md` covers workflow, git, and monorepo rules.

- `app/` — see `apps/times-up/app/AGENTS.md` for the reader UI, its auth, and its
  cache-key rules.
- `api-blood/` — see `apps/times-up/api-blood/AGENTS.md`; owns the `times_up` database and the HTTP contract.
- `jobs-blood/` — separate jobs runner binary; owns the poller and scheduled jobs.
- Identity is `user-api` (OAuth2 Code + PKCE via `user-client`). Every reader
  signs in, and the API identifies a user from the JWT subject — there is no
  per-browser cookie.
- Work on both halves together: `node scripts/build.mjs`, `npm run build`, `npm run deploy`.
- Comment on the relevant GitHub issue with progress, noteworthy findings,
  stale assumptions, and important tradeoffs as they arise, and say how to
  verify the changes.
- Once pushed and deployed, move the relevant GitHub issue to in review for
  a manual person tester.

## Local dev breadcrumbs

- **Local Docker, not dev server, for verification.** Use `npm run deploy`. A fresh clone needs `npm install` and Blood 0.0.26 on PATH. `deploy/.env` stays untracked; never commit it.
- **Port 9000 conflict (WSL/ssh forward):** set `STORE_HOST_PORT=19000` and `S3_ENDPOINT=http://127.0.0.1:19000` when deploying locally, otherwise S3 sync/gateway can miss assets (504 from gateway to seaweedfs).
- **Dev server only for quick iteration:** `npm run dev:times-up` (proxies `/api` to 3001, `/user-api` to 3004). Do not use it as final UI verification.
- **Seed data:** `node apps/times-up/scripts/seed_dev.ts` (see script header for env/usage). Idempotent; safe for local dev DB only.
