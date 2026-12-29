# AGENTS.md

Identity product: accounts landing page (`app`, served at `/auth/`) plus the
shared identity API (`api-blood`). Root `AGENTS.md` covers workflow, git, and
monorepo rules.

- `app/` — see `apps/user/app/AGENTS.md` for the `uw-*` shell, CSRF handling,
  and the return-path allow-list.
- `api-blood/` — see `apps/user/api-blood/AGENTS.md` for the OAuth, session, and
  WebAuthn rules. It owns the `users` database.
- `umbrella/` — see `apps/user/umbrella/AGENTS.md`. Gateway-wide UI shared by
  every app (the `wb-apps-button` apps launcher) plus its catalog/meta client.
  This folder is the umbrella home; product UI does not go here.
- `client/` — see `apps/user/client/AGENTS.md`. Headless PKCE and JWT payload
  parsing, no DOM. `times-up` and `sloan` import it, so a change here reaches
  every signed-in surface; it is the browser half of the protocol `api-blood/` defines.
  Source-only: it exports `src/index.ts` and has no build step, so there is
  nothing to rebuild after an edit.
- `api-blood` is the shared identity service, not one product's backend: `times-up` and
  `sloan` sign in through it today and `fitness-api` already accepts its
  JWT, so a change here reaches every signed-in surface. Two consequences: keep
  it cloneable to its own repo (accounts and auth only, never product tables),
  and register clients as OAuth rows in the database rather than in code.
- Work on both halves together: `./gradlew deploy -Pargs="apps/user" -Papps=apps/user`, `./gradlew buildAll -Papps=apps/user`.
