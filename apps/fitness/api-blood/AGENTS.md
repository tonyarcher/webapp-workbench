# AGENTS.md

Fitness **API service** as a Blood package (`package.blood` + `.blood` files),
replacing the former Kotlin `fitness-api` at `/fitness/api/`. Own process, own
image, own `fitness` database. Identity is `user-api` (JWT `sub`).

- Do not put fitness tables in `user-api`.
- Without a Bearer token, requests fall back to a legacy local user id so the
  existing UI keeps working. Do not remove that path until the UI sends a
  `user-api` JWT.
- `DATABASE_URL` is required for data routes.
- Run `blood check` and `blood test` after edits.
- Schema changes are numbered SQL migration files in `db/migration/`.
