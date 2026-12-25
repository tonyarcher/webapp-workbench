# Gitea -> Forgejo migration

## Context

Our Gitea is pinned at `1.27.3`. Forgejo supports transparent in-place database
upgrades only from **Gitea 1.22 or earlier** (see
<https://forgejo.org/2024-12-gitea-compatibility/>). A direct image swap on a
1.27 database is unsupported. The supported path for 1.27.3 is a **repo-by-repo
API migration** into a fresh Forgejo instance, which carries git history,
issues, PRs, labels, milestones, releases, LFS pointers, and wikis, with no
change to clone URLs after cutover.

Target image: `codeberg.org/forgejo/forgejo:17.0.5`, pinned because 17.0.5
fixes CVE-2026-159194 (exploited Actions secret access). Forgejo 17.x is
supported until 28 Jan 2027; 15.x LTS until 15 Jul 2027.

What stays identical after cutover:

- Public web URL `/git/` (gateway strips the prefix; `ROOT_URL` carries it).
- SSH host port (`2222`) and advertised SSH domain.
- `user-api` OAuth client id `gitea` and `GITEA_OAUTH_SECRET`. No identity
  migration. Forgejo supports PKCE, so the no-PKCE carve-out in
  `deploy/.env.example` can be removed once cutover is verified.
- Postgres server and SeaweedFS S3 endpoint.

## Before you start

1. Back up both halves of Gitea while it is stopped or quiescent:

    ```sh
    docker compose -f deploy/docker-compose.yml exec postgres pg_dump -U "$POSTGRES_USER" gitea > gitea-db.sql
    docker run --rm -v gitea-data:/data -v "$PWD":/backup alpine tar czf /backup/gitea-data.tgz -C /data .
    ```

    A database dump without the `gitea-data` volume (or vice versa) cannot
    restore the forge.

2. Create a minimally scoped Gitea admin access token under
   **Settings -> Applications** (repository read plus admin read; revoke it
   after migration). Export it as `GITEA_ADMIN_TOKEN` in the shell (never in
   git). Forgejo's migrate API needs that token as `auth_token` to pull from
   the Gitea source.

## 1. Start Forgejo alongside Gitea

The opt-in overlay `deploy/docker-compose.forgejo.yml` adds a `forgejo`
service with a fresh `forgejo` Postgres database, fresh `forgejo-data`
volume, and S3 object storage on SeaweedFS. It does **not** cut over `/git/`
or SSH.

Create the database and bucket once (both are idempotent):

```sh
docker compose -f deploy/docker-compose.yml exec postgres psql -U "$POSTGRES_USER" -d postgres \
  -c "SELECT 'CREATE DATABASE forgejo' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'forgejo')\gexec"
mc mb --ignore-existing workbench/forgejo
```

Start Forgejo:

```sh
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.forgejo.yml up -d forgejo
```

Log in once through `http://127.0.0.1:3001` with a local admin account to
create the first admin (or set one via `forgejo admin user create`), then make
a Forgejo admin token and export it as `FORGEJO_ADMIN_TOKEN`.

## 2. Wire user-api OAuth

Register the same OIDC client in Forgejo using the existing `gitea` client id
and secret from `deploy/.env`:

```sh
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.forgejo.yml \
  exec forgejo forgejo admin auth add-oauth \
  --provider openidConnect --name user-api \
  --key=gitea --secret="$GITEA_OAUTH_SECRET" \
  --auto-discover-url="$GITEA_OAUTH_ISSUER/.well-known/openid-configuration" \
  --scopes="openid profile" --groups-enabled=false
```

The redirect URI registered in `user-api` must be
`https://<host>/git/user/oauth2/user-api/callback`. This CLI command is a
one-time setup step: `add-oauth` is not rerun-safe if `user-api` already
exists. Confirm sign-in works before migrating, and grant the token's account
admin rights in Forgejo.

Create every user and organization that owns source repos on Forgejo before
migration (via the admin UI or `forgejo admin user create` /
`forgejo admin org create`). The migration script preflights owner logins and
fails with the exact missing list if any are absent.

Forgejo restricts migration sources by default: set
`FORGEJO__migration__ALLOWED_DOMAINS` and/or
`FORGEJO__migration__ALLOW_LOCALNETWORKS` in the overlay if the source host is
blocked. Pulling over HTTPS from the public `/git/` URL avoids local-network
restrictions.

## 3. Migrate repositories

Dry run first, then apply:

```sh
node tools/migrate-gitea-to-forgejo.mjs --source https://<host>/git --target http://127.0.0.1:3001
node tools/migrate-gitea-to-forgejo.mjs --source https://<host>/git --target http://127.0.0.1:3001 --apply
```

The script is idempotent: it skips full names already present in Forgejo. It
migrates issues, labels, milestones, PRs, releases, wikis, and LFS.

Verify on Forgejo before cutover: repo count, a few issue/PR threads, a wiki
page, an attachment, and an LFS object (now served from `forgejo` in S3).

## 4. Cut over

1. Stop Gitea: `docker compose -f deploy/docker-compose.yml stop gitea`.
2. Change `deploy/docker-compose.yml` so `/git/` in
   `deploy/nginx/default.conf.template` points at `forgejo:3000`, and fold the
   overlay's Forgejo service into the main compose file. Move **all four SSH
   settings** from `gitea` to `forgejo` so advertised clone URLs do not change:
    - `FORGEJO__server__SSH_LISTEN_PORT: '22'`
    - `FORGEJO__server__SSH_DOMAIN: ${GITEA_SSH_DOMAIN:-localhost}`
    - `FORGEJO__server__SSH_PORT: ${GITEA_SSH_PORT:-2222}`
    - port mapping `${GITEA_SSH_BIND:-127.0.0.1}:${GITEA_SSH_PORT:-2222}:22`

    Update `apps.json` (`"git": "forgejo"`) and `deploy/.env.example`.

3. Deploy gateway + forgejo: `./gradlew deploy -Pargs="forgejo gateway" -Papps=forgejo,gateway`.
4. Confirm HTTPS sign-in over `user-api`, clone over HTTPS and SSH, issues,
   wikis, and S3-backed attachments/LFS.

## Rollback

Attachments, LFS, avatars, archives, and packages now live in the `forgejo`
bucket on SeaweedFS instead of the local `gitea-data` volume. Backups must
therefore include the `forgejo` Postgres database, the `forgejo-data` volume
(git repositories and wikis), **and** the `forgejo` S3 bucket.

Until the old `gitea` service and `gitea-data` volume are deleted, rollback is
to stop `forgejo`, start `gitea`, and revert the gateway upstream to
`http://gitea:3000`. Forgejo's own writes during the verification window are
not copied back to Gitea, so keep the cutover window short.
