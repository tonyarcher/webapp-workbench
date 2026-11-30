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
python tools/verify.py --changed   # formatters and linters for changed files
```

For one module, or a narrower intersection, scope further. Scoped runs omit repo-wide
secret and dependency scans.

```sh
python tools/verify.py --changed
python tools/verify.py --module apps/times-up
python tools/verify.py --module apps/times-up --changed
```

Run bare `python tools/verify.py` only when a repository-wide scan is explicitly requested.

Everything that can build on a host, JS workspaces and Kotlin APIs together, in
one command from the repo root:

```sh
./gradlew buildAll              # JS workspaces + all APIs
./gradlew buildJvm              # Kotlin APIs only (bootJar)
./gradlew buildNode             # JS workspaces only
./gradlew checkAll              # API tests, detekt, Jacoco gates
./gradlew buildAll -Papps=times-up   # one app, by id, alias, or folder path
```

The Gradle wrapper is local-only (`gradle wrapper` generates it; nothing is
committed), and the Python entry points fall back to `gradle` on PATH.

Per-app dev servers are `npm run dev:<app>`. The full set is the `dev:*` scripts
in the root `package.json`; read that rather than a list here.

## Deployment

`deploy/` holds the nginx reverse-proxy gateway stack: a hello page at `/` and
each app under its own subpath, with one path per UI and per API. The routes are
hand-authored in `deploy/nginx/default.conf.template`, which the deploy task
renders to `default.conf` on every run.

```sh
python deploy.py             # build, render the gateway, mint certs, compose up
python deploy.py apps/times-up # reader UI + API
python deploy.py --status
```

Both Python entry points are thin wrappers over the root Gradle build. See
`deploy/README.md` for TLS, the remote-daemon tunnel, and data volumes, and
`deploy/AGENTS.md` for the rules that govern the stack.
