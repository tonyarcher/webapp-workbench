# AGENTS.md

Docker Compose reverse-proxy stack. Workflow and monorepo rules: repo-root
`AGENTS.md`.

## Generated files

- `nginx/default.conf` is **generated** from `default.conf.template` on every
  deploy run. Never edit it. Edit the template.
- `hello/apps.json` is **generated** next to it from `apps.json` (labelled
  entries only) and served at `/apps.json` on both origins for the umbrella
  apps launcher. Never edit it by hand.
- The template gains a 443 server and cert paths only when `TLS_HOSTS` is set.
- `gateway/certs/` holds a generated leaf cert and key plus the local CA. It is
  gitignored. **Never commit a key.**
- `hello/index.html` is the page at `/`. Link **text** is the project name; the
  `href` is the subpath, which is `/auth/` for Accounts.

## Rules

- TypeScript and Blood compile on the **host** before deploy
  (`npm run build:blood` and `npm run build`). Static apps are published
  to the object store and served by the gateway; API images copy host-built
  native or WASI binaries.
- **Do not compile inside Docker.** Do not run `tsc`, Vite, or `blood` in
  Docker images; copy host-built artifacts. Do not delete the lockfile.
- Every image's build context is the **repo root**, so `.dockerignore` is what
  keeps the npm tree off the daemon. Do not move `deploy/` or change the contexts
  without checking that every image still builds.
- App images listen on `3000` internally. The gateway publishes host `80`
  always, and `443` **even with TLS off** ÃÂ¢ÃÂÃÂ free the host port or drop the
  mapping if something else holds 443.
- `pgdata` is not migrated across a Postgres **major** bump: the stack will not
  start, and postgres says so plainly (`database files are incompatible with
server`). A local volume can be removed and re-seeded; one holding real data
  needs `pg_upgrade` or a dump and restore. See `deploy/README.md`.
- `APP_BASE_PATH` is public, not a secret. It is baked at the **host** Vite build
  so assets and service workers resolve under the subpath. Editing `dist/` by
  hand to fix paths does not survive the next build.
- The gateway strips each app's prefix. Routes are hand-authored in
  `default.conf.template`; only some apps carry a `basePath` in `apps.json`, so
  adding an app means editing both.
- The gateway applies per-client-IP flood limits (`limit_req`/`limit_conn`)
  keyed on `$binary_remote_addr`. If a reverse proxy is ever put in front,
  add `real_ip` or every client shares one bucket.

## Services

Identity is `user-api`. Every other API is its own compose service with its own
database. **Do not route product data through `user-api`.**

Postgres is tuned in compose `command` flags for the 16 GB host:
`shared_buffers=3GB`, `effective_cache_size=10GB`, `work_mem=16MB`,
`maintenance_work_mem=512MB`, `shared_preload_libraries=pg_stat_statements`,
`autovacuum_naptime=15s`, `autovacuum_vacuum_cost_limit=1000`. Revisit those
sizes if the host memory changes. V79 creates `pg_stat_statements` in
`times_up` when the library is preloaded and lowers autovacuum thresholds on
the hot Times Up tables; the extension needs a Postgres restart after the
preload setting changes.

OAuth redirect URIs live in the `oauth_redirect_uris` table, and WebAuthn
origins come from `WEBAUTHN_ORIGINS`. If the origin is not localhost or
127.0.0.1, add matching redirect rows for it ÃÂ¢ÃÂÃÂ **do not expect the API to
derive them from the environment.**

## S3 object store (every static app)

Every static app's assets live in an S3-compatible object store that the gateway
nginx fronts on **both** hosts: the subpaths on the API origin and the asset
origin. The per-app UI containers are gone, so the store is **required** ÃÂ¢ÃÂÃÂ an
unset `S3_BUCKET` fails the deploy rather than falling back.

- The document is the store's `index.html`, rendered by the publish step: the
  app's `#app-config` block is rewritten with its own API origin before upload,
  and the document's `base` is the app's `basePath` (from `apps.json`), so its
  script, stylesheet, manifest and icon links resolve on the asset origin
  unchanged. The client resolves its API base at runtime from that block (then a
  dev `VITE_API_BASE`, then the relative `${BASE_URL}api`), so the built dist/
  is host-independent. Every app's entry point reads the block at boot and hands
  it to `src/services/config.ts`, so the services stay free of DOM.
- One S3 seed drives the whole store: `S3_ENDPOINT`, `S3_BUCKET`, `S3_PREFIX`,
  `S3_REGION`, and one API-base key per API-backed app (`TIMES_UP_API_BASE`,
  `SLOAN_API_BASE`, `FITNESS_API_BASE`, `RADIO_API_BASE`; see
  `.env.example`). `S3_BUCKET` is required: the gateway serves every static app
  from the store, so an unset bucket fails the deploy rather than falling back
  to a container that no longer exists.
- `bun scripts/deploy.mjs` creates the bucket first (`mc mb --ignore-existing`, or
  `aws s3 mb`), then mirrors each static app's `dist/` into it with
  `aws s3 sync --delete`, adding `--endpoint-url $S3_ENDPOINT` only when it is
  set (SeaweedFS / an S3-compatible cloud); real AWS sends none, and it then
  uploads the rendered document (with the app's API origin) over the raw
  `index.html`. When the AWS CLI is not on PATH it falls back to the `mc`
  client (`mc mirror --overwrite --remove` + `mc cp`), reading
  `S3_ACCESS_KEY`/`S3_SECRET_KEY` and handing them to `mc` in
  `MC_HOST_<alias>` rather than argv. See `scripts/deploy.mjs`. The
  bucket is created by the publish rather than a one-shot seeder service, so
  there is no second store image to keep in sync. Either path needs a live
  store and credentials, so neither is exercised by a local check.
- The published set is every catalog app with a `basePath` and a JavaScript
  workspace ÃÂ¢ÃÂÃÂ read `apps.json` rather than trusting a list here. Serving is
  same-origin through the gateway proxy, so `user-web` (SameSite=Lax session
  cookie, origin-absolute `/user-api/` calls) works from the store unchanged.
  The JVM APIs ship no `dist/` and are not published.
- One nginx container serves both origins via `server_name`: the existing API
  origin and the asset origin. The same generated per-app location set is
  emitted into both server blocks, so a subpath on the API origin and the asset
  origin serve an app identically from one definition. The asset-origin block
  itself is emitted only when `ASSETS_HOST` is set; the API origin's subpaths
  need only `S3_BUCKET`. Each app is served under its own base path so Vite's
  base-relative output resolves unchanged: the hashed
  `/assets/*`, the document, and the PWA files (`sw.js`, the web manifest, the
  icons) all come from the store. The document location carries a CSP
  (`default-src 'self'`, `script-src 'self'`, `style-src 'self'
'unsafe-inline'` ÃÂ¢ÃÂÃÂ every client ships inline styles, see S3Csp ÃÂ¢ÃÂÃÂ
  `img-src 'self'` data: https:), plus `connect-src` each API-backed app's
  own origin.
  There is no SPA fallback ÃÂ¢ÃÂÃÂ only the base path serves the document ÃÂ¢ÃÂÃÂ so a
  hash-routed app works as-is and a history-routed app needs a fallback added
  before it can move. A local SeaweedFS store (replacing MinIO, whose images no
  longer pull), reachable on a loopback-only host port so the host's AWS CLI can
  publish to it, backs it.
- The local store is SeaweedFS pinned at `chrislusf/seaweedfs:4.58`. Its S3
  gateway rejects signed requests unless an identity is configured, so compose
  copies the inline `seaweedfs_s3` config to `/tmp/seaweedfs-s3.json` at run
  from `S3_ACCESS_KEY`/`S3_SECRET_KEY` (identity `workbench`, actions
  `Admin,Read,Write,List,Tagging`) ÃÂ¢ÃÂÃÂ the config shape lives in compose, the
  secret never lands in an image. The S3 gateway listens on `8333` in-container
  and is published loopback-only on host `9000`
  (`S3_ENDPOINT=http://127.0.0.1:9000`); the gateway reaches it on the compose
  network as `http://seaweedfs:8333`.
- The identity file also carries an `anonymous` `Read` identity, and that is
  load-bearing: the asset-origin nginx proxies `/assets/*` to the store with a
  plain `proxy_pass`, which sends no AWS signature, so without anonymous read
  every asset would answer 403. The store is loopback-only and holds public
  assets, so that is the intended exposure ÃÂ¢ÃÂÃÂ but it is why the identity cannot be
  dropped. The host port is `STORE_HOST_PORT`-overridable. A remote deploy
  forwards the store to `STORE_TUNNEL_PORT` (default 19000, distinct from the
  local store's 9000) and rewrites `S3_ENDPOINT` to that tunnel port, so a
  local store cannot receive a remote publish.
- For a local deploy, read the port the store actually published
  (`docker port deploy-seaweedfs-1`) before setting `S3_ENDPOINT` /
  `STORE_HOST_PORT`. Port 9000 is normally SeaweedFS itself, not a conflict:
  pointing the endpoint at an unused port makes the publish step fail with a
  connection refused. Only move the port when another process really holds it.

**Asset-origin account rows:** the asset origin is a new browser origin, so each
app served from it needs an `oauth_redirect_uris` row for its client (the app
root on that origin, `<asset origin>/<basePath>`) and an entry in
`WEBAUTHN_ORIGINS` ÃÂ¢ÃÂÃÂ add both, as with any non-localhost origin. When TLS is on,
`ASSETS_HOST` joins the minted leaf's SANs automatically; a provided cert
(`TLS_CERT_FILE`) must cover it too, or the deploy warns.

## Schema docs

The `tbls` schema docs document every
Postgres database with [tbls](https://github.com/k1LoW/tbls) ÃÂ¢ÃÂÃÂ the actively
maintained single-binary replacement for SchemaSpy, whose upstream has been
quiet since 2023 ÃÂ¢ÃÂÃÂ renders one static HTML page per database, and syncs the
site to the object store under <S3_PREFIX>/schema-docs/. The gateway serves
it at /schemas/ on the API origin only; the hello page links it as Schemas.

- Regenerate with `tbls` (on PATH; POSTGRES_HOST must
  reach the database ÃÂ¢ÃÂÃÂ on the host that means a published loopback port or a
  tunnel, since generation no longer runs inside the compose network). The
  deploy task also runs it automatically after any deploy that includes an
  API service when POSTGRES_HOST is set (migrations may have run;
  SCHEMA_DOCS_AUTO=0 disables), warning instead of failing when generation
  fails or no host is configured. The graph explorer is a browser-side JavaScript bundle
  (apps/schema-docs/explorer) published with the site.
- The database list is SCHEMA_DOCS_DATABASES (see deploy/.env.example); tbls
  reads catalogs only, but it connects with the shared POSTGRES_USER
  credentials, so run it only against a stack whose Postgres you would let a
  tool read.
- The runner deletes store objects under the schema-docs prefix that the new
  render did not produce. Nothing outside that prefix is touched.
- The pages carry table and column names (no row data).
- /schemas/ can sit behind sign-in: set SCHEMA_DOCS_REQUIRE_LOGIN=1 and the
  gateway checks the session cookie against user-api per-app access grants
  (GET /me/access?app=schema-docs).
  Signed-out visitors go to /auth/?return=/schemas/; signed-in users without
  a grant get 403. Grants are data (app_access rows in the users database),
  managed on the accounts admin screen at /auth/ ÃÂ¢ÃÂÃÂ itself gated by the
  admin role on the user-web app. Bootstrap the first admin by SQL
  (see deploy/.env.example). Unset (the default) keeps /schemas/ public
  like every other static app.

## Storage maintenance

Docker never garbage-collects, so the daemon's disk grows with every deploy
(images and build cache). The cleanup job lives in the ops-scripts repo, not
here: the cleanup job in ops-scripts (cron/docker/README.md). Run it
when `docker system df` shows large reclaimable space or a deploy hits disk
pressure. SeaweedFS and Postgres are infrastructure: the store holds only
republished assets and the databases are small, so reclaim Docker images and
build cache before touching either.

## Secrets

`deploy/.env` is created from `deploy/.env.example` and is gitignored. Compose
interpolates `${POSTGRES_*}` from it at **run** time, as a project-directory
`.env` ÃÂ¢ÃÂÃÂ never as an image `COPY`. Never commit it.
