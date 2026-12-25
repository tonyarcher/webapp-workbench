# Deployment

Docker Compose stack that runs a reverse-proxy gateway in front of the static
SPAs and their APIs. It is designed to run on a remote Ubuntu host with Docker
(or any Docker-compatible container runtime) already installed.

## Layout

- `docker-compose.yml` — the stack definition. The gateway always publishes
  host ports `80` and `443`; with TLS off nothing listens on 443, but Docker
  still binds the host port — if yours is taken, comment out the `443:443`
  mapping (or stop the other listener) before `up`.
- `nginx/default.conf.template` — **the gateway config, and the only place
  routes are defined.** `./gradlew deploy` renders it to `nginx/default.conf`
  (gitignored, never edit it) on every run; a direct `docker compose` needs a
  `./gradlew deploy -Pargs="status"` first.
- `hello/index.html` — static hello-world page copied into the `gateway` image
  and served at the root `/`.
- `gateway/` — Dockerfile for the gateway image, built from the `deploy/`
  context.
- One directory per app holding its Dockerfile, and for static apps its
  `nginx.conf`. `ls deploy/` is the list; it is not written down here.

All app Dockerfiles use the repo root as the build context (`context: ..` in
compose). TypeScript and Kotlin compile on the host through Gradle
(`./gradlew buildAll`; `./gradlew deploy` runs it first), and the images copy
`dist/` or boot jars. Each app container listens on port `3000` internally and
the gateway strips the prefix. Never run `tsc`, Vite, or Gradle inside Docker.

## Routes

**Routes are not listed here.** They are the `location` blocks in
`nginx/default.conf.template`, which is hand-authored. Read it — it is the
source of truth, and a table in this file could only ever be a stale copy of it.

Two things worth knowing without reading every block: the gateway serves a hello
page at `/` and one subpath per UI _and_ per API, so a product API normally sits
under its own app's path — the identity API is the exception, top-level at
`/user-api/`, because every app authenticates against it. A bare path such as
`/sloan` redirects to its trailing-slash form. Each static app's subpath
has its base baked in at the host Vite build via `APP_BASE_PATH`, so relative
assets, manifests, and service workers resolve correctly behind the gateway.

Static apps are nginx containers serving the built `dist/` at the root after the
strip, with gzip, an SPA fallback to `index.html`, no-cache for the shell and
service worker, and long-lived immutable caching for hashed `/assets/`.

## Build and run

From the repo root, use the deploy task. It rebuilds images and starts
the stack, and it picks a Docker engine automatically (see below):

```sh
./gradlew deploy        # gradlew.bat on Windows
npm run deploy         # same entry point
```

Useful flags:

```sh
./gradlew deploy -Pargs="local"            # force the local Docker engine
./gradlew deploy -Pargs="remote"           # force the SSH-tunneled remote engine
./gradlew deploy -Pargs="no-build"         # start without rebuilding images
./gradlew deploy -Pargs="build-only"       # build images only
./gradlew deploy -Pargs="status"           # docker compose ps
./gradlew deploy -Pargs="down"             # stop and remove the stack
```

## The object store (required)

Every static app is served by the gateway from an S3-compatible object store, so
`S3_BUCKET` must be set in `deploy/.env` — without it the deploy fails before it
renders the gateway config. The per-app UI containers are gone, so there is no
same-origin fallback.

`gradle deploy` creates the bucket, mirrors each app's `dist/` into it, then
writes the rendered document over `index.html`. It needs the AWS CLI or `mc` on
PATH, plus credentials (`S3_ACCESS_KEY`/`S3_SECRET_KEY`, or the standard AWS
env/profile).

The store must be reachable from the **host** running the deploy, because the
publish runs there and not in a container:

- **Local engine** — the bundled SeaweedFS publishes on `127.0.0.1:9000`, so
  `S3_ENDPOINT=http://127.0.0.1:9000` reaches it. On a fresh stack, start the
  store first, because the publish runs before `compose up`:
  `docker compose -f deploy/docker-compose.yml up -d --build seaweedfs`
- **Remote engine** — the store binds the remote's loopback, so forward it
  through the same tunnel (`./gradlew tunnel -Paction=up` forwards it on `9000`
  by default) and point `S3_ENDPOINT` at `http://127.0.0.1:9000`.

The two contend for host port `9000`: a local deploy needs that port free, or
`STORE_HOST_PORT` moved with `S3_ENDPOINT` following it. The tunnel skips its
store forward when the port is already taken, so the Docker tunnel comes up
either way.

## One app

Pass an app name to rebuild that image and recreate only that service.
Do this from the repo root — not from `apps/<name>/`. The Dockerfiles use
the monorepo as the build context, and tunnel vs local Docker lives in
one place.

```sh
./gradlew deploy -Pargs="apps/times-up" -Papps=apps/times-up    # rebuild + publish the UI and roll out the API
./gradlew deploy -Pargs="baseball" -Papps=baseball           # also accepted: baseball-tracker
./gradlew deploy -Pargs="lemmy sloan" -Papps=lemmy,sloan
./gradlew deploy -Pargs="remote times-up" -Papps=times-up
./gradlew deploy -Pargs="build-only lemmy" -Papps=lemmy
```

App names, short aliases, and folder forms are resolved from `apps.json`; an
unknown name fails with the list of valid ones.

`./gradlew deploy` compiles TypeScript on the host (Vite / tsc, with
`APP_BASE_PATH` for subpath SPAs) then copies `dist/` into nginx images.
`./gradlew buildAll -Papps=times-up` is the same host compile without Docker — useful as a
typecheck before a tunnel upload. Images do not run `tsc` or Vite.

The gateway listens on port `80` (plus `443` when `TLS_HOSTS` is set — see
HTTPS below). Visit `http://<host>/` for the hello page; the app subpaths are
the `location` blocks in `nginx/default.conf.template`.

## HTTPS: LAN deploy vs cloud deploy

The gateway serves plain HTTP unless `TLS_HOSTS` is set (comma/space-separated
hostnames) in `deploy/.env`. Every deploy renders
`deploy/nginx/default.conf` from `default.conf.template` — never edit the
rendered file — and mints or installs certificates before building the gateway
image, so remote daemons work too. Use a **hostname**, never a bare IP:
browsers only do passkeys on a registrable hostname. Passkeys additionally need
`https://` (or `localhost`); plain HTTP on a LAN IP gets passwords only.

### LAN deploy (local CA)

Pick a hosts-file name, e.g. `workbench.lan`:

1. Point it at the host. On each device, as admin:
    - Windows: `Add-Content "$env:SystemRoot\System32\drivers\etc\hosts" "`n10.0.0.63`tworkbench.lan"`
    - Linux/macOS: `echo '10.0.0.63 workbench.lan' | sudo tee -a /etc/hosts`
2. In `deploy/.env`:

    ```
    TLS_HOSTS=workbench.lan
    WEBAUTHN_RP_ID=workbench.lan
    WEBAUTHN_ORIGINS=https://workbench.lan
    ```

3. Deploy. The script mints a local CA and a leaf cert into
   `deploy/gateway/certs/` (gitignored) and bakes the leaf into the image.
4. Trust the CA once per device:
    - Windows (admin): `certutil -addstore Root deploy\gateway\certs\ca.crt`
    - Linux: copy `ca.crt` to `/usr/local/share/ca-certificates/` then `sudo update-ca-certificates`
    - macOS: `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain deploy/gateway/certs/ca.crt`
5. Register the origin with identity (DB rows, not code):

    ```sql
    INSERT INTO oauth_redirect_uris (client_id, redirect_uri)
      VALUES ('times-up', 'https://workbench.lan/times-up/') ON CONFLICT DO NOTHING;
    ```

    (Repeat per app origin; run with `docker compose exec postgres psql -U rss -d users`.)

6. Browse `https://workbench.lan/`. Set `TLS_REDIRECT=1` to send port-80 stragglers to https.

Delete the leaf (or set `TLS_FORCE=1`) to rotate; the CA persists so devices
keep trusting it.

### Cloud deploy (provided certs)

Point real DNS at the host, terminate issuance wherever you like (e.g.
certbot), and hand the PEM files to the deploy:

```
TLS_HOSTS=app.example.com
TLS_CERT_FILE=/path/to/fullchain.pem
TLS_KEY_FILE=/path/to/privkey.pem
WEBAUTHN_RP_ID=app.example.com
WEBAUTHN_ORIGINS=https://app.example.com
```

Same redirect-row step as LAN, with the `https://` origin. The local CA is
skipped entirely in this mode.

### Post-quantum posture

The gateway pins TLS 1.2 to ECDHE-only suites, so captured traffic stays
useless without the ephemeral key. Hybrid X25519MLKEM768 key exchange comes
from the OpenSSL 3.5 default in the pinned nginx image — no explicit curve
list, since a group the linked OpenSSL does not know fails nginx startup. New CA and leaf mints are ECDSA P-256; the first deploy with TLS on
rotates an existing RSA CA and leaf and prints a re-trust reminder — trust the
new `ca.crt` on each device again. Identity JWTs are ES256 with an RS256
grace period: pre-migration tokens verify until refresh TTL passes them, then
the RSA rows are dead weight an operator can delete.

## Remote Docker daemon (SSH tunnel)

The gateway config and hello page are baked into the `gateway` image (no bind
mounts), and each app build uses a build context from the repo root. All of it
is pushed through the Docker client to the remote daemon, so you can drive a
remote server from WSL or any machine.

`./gradlew deploy` targets the remote engine by default: before it builds anything, it
probes the tunnel on `127.0.0.1:2375` (and the object-store forward when a
publish will run) and starts it itself when either is down. When the tunnel
cannot come up it stops before building — it never falls through to a surprise
local deploy. Override with `--local`, `DEPLOY_TARGET`, or `DOCKER_HOST`.
Inspect or manage the tunnel with `./gradlew tunnel -Paction=up|down|status`.
The same tunnel must also carry the object store for a remote publish — see
**The object store (required)** above.

```sh
# Optional: expose the remote daemon yourself, then deploy.
# The entry point also detects this tunnel without setting DOCKER_HOST.
ssh -N -L 2375:/var/run/docker.sock user@remote-host

./gradlew deploy -Pargs="remote"
```

`DOCKER_TUNNEL` changes the tunnel URL (default `tcp://127.0.0.1:2375`). A
root `.dockerignore` sends only host-built `dist/` folders, boot jars, and
nginx.conf. Source, `node_modules/`, and `deploy/.env` stay off the tunnel.

## Data

Times Up state lives in the `times_up` Postgres database owned by
`times-up-api`. The nginx-served apps are stateless.

### Rename an existing Times Up database

Fresh volumes create `times_up` from the compose default. An existing volume
still names the reader database `rss`. Set `POSTGRES_DB=times_up` in
`deploy/.env`, stop the old API container, and rename the database before
deploying the renamed API:

```sh
docker ps --filter label=com.docker.compose.service=rss-api --format '{{.ID}}' |
  xargs -r docker stop
docker compose -f deploy/docker-compose.yml exec postgres \
  psql -U ${POSTGRES_USER:-rss} -d postgres \
  -c "ALTER DATABASE rss RENAME TO times_up;"
docker compose -f deploy/docker-compose.yml up -d postgres
```

Deploy `user-api` first so its Flyway migration renames the OAuth client,
redirect paths, and refresh-token client ids. Then recreate the gateway and
deploy both Times Up halves with `./gradlew deploy -Pargs="gateway apps/times-up" -Papps=gateway,apps/times-up`.
Rename `PUBLIC_API_BASE` to
`TIMES_UP_API_BASE` in `deploy/.env`; the legacy key remains accepted during the
transition and its `/rss-reader/api` path is rewritten. The API accepts legacy
`RSS_*` environment names and the legacy JWT audience during the transition.
Existing body and excerpt objects stay under their stored `rss/` keys; new
objects use `times-up/`. Browser settings, auth state, and IndexedDB rows migrate
on first launch.

## Postgres major-version upgrades

The image is pinned to a Postgres **major** in `deploy/postgres/Dockerfile`, and a
major bump cannot read an existing data directory: postgres refuses to start with
`FATAL: database files are incompatible with server` and the whole stack never
comes up. `pgdata` is not migrated for you.

- A **local** stack can just lose the volume: `docker volume rm deploy_pgdata`.
  It is dev data, and the next deploy re-seeds it from `initdb/`.
- A deployment holding **real data** must be migrated instead — `pg_upgrade` on
  the host, or a dump and restore. Do not delete that volume.

## Forgejo git + wiki

Forgejo runs at `/git/` behind the gateway and renders `README.md` and
`AGENTS.md` in the web UI. Each repo has its own wiki. Attachments, LFS,
avatars, archives, and packages are stored in the `forgejo` bucket on
SeaweedFS (S3); git repos and wikis live in the `forgejo-data` volume.

1. Fresh `pgdata` volumes create the `forgejo` database via the baked-in
   `deploy/postgres/initdb/10-forgejo.sql` (the postgres image builds from
   `deploy/`, like the gateway, because remote daemons cannot use host bind
   mounts). Existing volumes need one manual step after postgres is up:

    ```sh
    docker compose -f deploy/docker-compose.yml up -d postgres
    docker compose -f deploy/docker-compose.yml exec postgres psql -U ${POSTGRES_USER:-rss} -d postgres -c "SELECT 'CREATE DATABASE forgejo' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'forgejo')\gexec"
    ```

    Create the S3 bucket once (idempotent): `mc mb --ignore-existing workbench/forgejo`.

2. Set in `deploy/.env` (existing `GITEA_*` names are kept for the OAuth client
   and clone URLs):

    ```
    GITEA_ROOT_URL=https://<host>/git/
    GITEA_SSH_DOMAIN=<vpn-host>
    GITEA_SSH_BIND=<vpn-address>
    GITEA_SSH_PORT=2222
    GITEA_OAUTH_SECRET=<same secret as OAUTH_CLIENT_SECRETS=gitea=...>
    GITEA_OAUTH_ISSUER=https://<host>/user-api
    ```

    `GITEA_SSH_BIND` defaults to `127.0.0.1`. Set it to the VPN address
    (e.g. `10.13.13.1`) or `0.0.0.0` behind a firewall, or VPN clients
    cannot reach SSH.

3. Deploy: `./gradlew deploy -Pargs="forgejo gateway" -Papps=forgejo,gateway`. Forgejo migrates its database on
   first boot (`INSTALL_LOCK` is true for a headless install: env seeds
   `app.ini`, so no web-installer step is needed).
4. Create the first local admin (headless install has no web installer), then
   register `user-api` as an OIDC authentication source once:

    ```sh
    docker compose -f deploy/docker-compose.yml exec -u 1000:1000 forgejo forgejo admin user create \
      --username admin --password "<strong-password>" --email admin@example.invalid --admin
    docker compose -f deploy/docker-compose.yml exec -u 1000:1000 forgejo forgejo admin auth add-oauth \
      --provider openidConnect --name user-api \
      --key=gitea --secret="$GITEA_OAUTH_SECRET" \
      --auto-discover-url=http://user-api:3000/.well-known/openid-configuration \
      --scopes="openid profile"
    ```

    Discovery uses the compose-internal `user-api` address: the container
    cannot resolve the public gateway hostname, and the discovery document
    publishes the public `authorization_endpoint` and callback for browsers.
    `user-api` issues no email claim, so Forgejo cannot auto-link the very first
    OIDC login to the local admin by email: sign in with `user-api` once and
    complete the **Link account** screen using the local admin username and the
    generated password. Later logins go straight to the dashboard.

    The redirect URI registered in `user-api` is
    `https://<host>/git/user/oauth2/user-api/callback`. Mirror a GitHub repo
    (`New Migration` or `New Mirror`). Clone over
    `ssh://git@<vpn-host>:2222/<user>/<repo>.git` from the VPN.

5. Back up the `forgejo` Postgres database, the `forgejo-data` volume (git
   repos and wikis), and the `forgejo` S3 bucket. Any one alone cannot restore.
