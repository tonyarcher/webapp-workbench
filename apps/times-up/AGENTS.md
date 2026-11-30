# AGENTS.md

Times Up product: reader UI (`app`) plus JSON API and feed poller (`api`). Root
`AGENTS.md` covers workflow, git, and monorepo rules.

- `app/` — see `apps/times-up/app/AGENTS.md` for the reader UI, its auth, and its
  cache-key rules.
- `api/` — see `apps/times-up/api/AGENTS.md` for the API, the global feed pool, and
  the poller's shutdown rule. It owns the `times_up` database; do not put Times Up tables
  in `user-api`.
- Identity is `user-api` (OAuth2 Code + PKCE via `user-client`). Every reader
  signs in, and the API identifies a user from the JWT subject — there is no
  per-browser cookie.
- Work on both halves together: `python deploy.py apps/times-up`, `python build.py apps/times-up`.
- Comment on the relevant GitHub issue with progress, noteworthy findings,
  stale assumptions, and important tradeoffs as they arise, and say how to
  verify the changes.
- Once pushed and deployed, move the relevant GitHub issue to in review for
  a manual person tester.
