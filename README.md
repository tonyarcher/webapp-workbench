# webapp-workbench

A sandbox of small webapp ideas — personal tools and a portfolio. Every app is
an SPA focused on one thing, served behind the same reverse-proxy gateway.

## What is in here

Apps and shared code live in `apps/`, and the Compose gateway
stack in `deploy/`. **This file deliberately does not list them** — the app map,
its workspaces, compose services, aliases, subpaths, and boot jar paths all live
in `apps.json`, and the directories on disk are the truth for what exists. Read
those rather than trusting a table that can only go stale.

Each app directory carries its own `AGENTS.md` with the conventions and gotchas
that apply to it.

## What Times Up does

Times Up keeps one copy of each feed and stores per-user reading state
separately. Article text is treated as input: a one-time extractor learns topic
keys and evidence, then the body and full excerpt can live in the object store.
Features read learned metadata, so search, clusters, alerts, and provenance do
not depend on retaining article text. The reader still opens full bodies on
demand. `apps/times-up/OVERVIEW.md` explains the app, and `apps/times-up/FEATURES.md` records shipped behavior.

Views, sorting rules, export formats, and the storage tiers are described in
each app's own documentation; read `apps/times-up/README.md` and the `AGENTS.md`
files in that tree rather than a table that would go stale.

## Getting started

```sh
npm install        # installs all workspaces and builds the library dists
npm run build      # builds every workspace
npm test           # runs every workspace's tests
npm run build:blood      # Blood native binaries (via scripts/build-blood.mjs)
```

Install the Blood toolchain (0.0.27) from https://github.com/anomalyco/blood/releases
and put `$HOME/.blood/bin` on PATH. CI installs and caches the same release.

Everything that can build on a host, JS workspaces and Blood APIs together:

```sh
(cd apps && blood check && blood lint && blood test)
npm run build:wasm       # opt-in WASI preview1 .wasm artifacts (scripts/build-blood.mjs)
npm run build                 # JS workspaces
```

Five packages (`user`, `silo`, `eightball`, `sloan` api-blood, and `https-proxy`)
are excluded from `npm run build:wasm` because Blood 0.0.27's `wasm32-wasip1` target
does not link syscalls (the emitted modules import only `proc_exit` and exit 1).
Native builds for those packages still build with `blood build` in the package directory.

Per-app dev servers are `npm run dev:<app>`. The full set is the `dev:*` scripts
in the root `package.json`; read that rather than a list here.

## Deployment

`deploy/` holds the nginx reverse-proxy gateway stack: a hello page at `/` and
each app under its own subpath, with one path per UI and per API. The routes are
hand-authored in `deploy/nginx/default.conf.template` and rendered to
`default.conf` for deployment.

```sh
npm run deploy
docker compose -f deploy/docker-compose.yml ps
```

See
`deploy/README.md` for TLS, the remote-daemon tunnel, and data volumes, and
`deploy/AGENTS.md` for the rules that govern the stack.
