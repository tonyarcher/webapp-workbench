# buildSrc — shared build logic, and splitting an API off

buildSrc holds everything the monorepo's Gradle builds share:

- `workbench.kotlin-api.gradle.kts` — the precompiled convention plugin every
  Kotlin API applies (`id("workbench.kotlin-api")`): plugin set, JVM 27
  toolchain with warnings as errors, baseline dependencies (webmvc, data-jpa,
  flyway, Jackson 2 trio, postgres, webmvc-test, kotlin-test-junit5),
  dependency locking, Detekt (shared `detekt.yml` at the repo root, compiler
  pinned to 2.4), and the JaCoCo gates (80% lines; branches 80% default or
  a lower value via the `jacocoBranchMinimum` extra property; excludes via the
  `jacocoExcludes` extra property). Per-module build files keep only group,
  extra dependencies, `bootRun` environment, and those two JaCoCo properties.
- `buildSrc/build.gradle.kts` — the single bump point for every plugin
  version. API modules declare no versions.
- The root deploy/catalog machinery (`AppCatalog`, `AppMappings`,
  `GatewaySupport`, `S3*`, `DeploySupport`, `ComposeSupport`, `SchemaDocs*`)
  for building and deploying the whole workbench from `apps.json`.

## Splitting one API into its own repo

Each API is deliberately separable: own database, own process, no shared
tables, HTTP/JWT boundaries only. The module's lockfile
(`gradle.lockfile` beside its build file) travels with it. To clone one out:

1. Copy `apps/<app>/api/` to the new repo root.
2. Copy this `buildSrc/` directory (convention plugin + version pins) and
   the root `detekt.yml` beside it.
3. Add a minimal `settings.gradle.kts` (`rootProject.name = "<app>-api"`)
   and the Gradle wrapper (`gradle/wrapper` + `gradlew*` from this repo).
4. The module build file already references only the convention plugin, its
   own extra dependencies, and the two JaCoCo extra properties — nothing
   else in the monorepo. `gradle check` should pass unchanged; regenerate
   lockfiles only if you change dependencies.
5. Anything the API reached over HTTP (identity JWKS, sibling APIs) stays an
   HTTP dependency on the clone; point its environment at the deployed
   origins. Database credentials and `DATABASE_URL` are runtime env, never
   build input.

Keep shared build logic here rather than in module files: a change in this
directory is the one place a convention (toolchain, Detekt floor, baseline
dependencies) moves for every API at once.
