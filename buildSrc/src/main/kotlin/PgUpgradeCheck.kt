package workbench

import java.io.File
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.time.Instant

/*
 * Verify the Postgres 17 -> 18 upgrade in prod, ported from
 * tools/check_pg_upgrade.py. Read-only: checks the server version, compares
 * per-table row counts against the recorded floor (loss fails, growth is
 * fine), and verifies every public route and API boot log.
 */

internal const val PG_GATEWAY: String = "http://10.0.0.63"
internal const val PG_DATABASES_SQL: String =
    "select datname from pg_database where datistemplate = false " +
        "and datname not in ('postgres','template0','template1') order by datname;"

internal val PG_ROUTES: List<String> = listOf(
    "/user-api/healthz",
    "/times-up/api-blood/healthz",
    "/auth/",
    "/times-up/",
    "/fitness/",
    "/sloan/",
    "/radio-station/",
    "/basketball/",
    "/football/",
    "/baseball/",
    "/clipstack/",
    "/calendar-sync/",
    "/eightball/",
    "/logs/login",
    "/git/",
)

internal val PG_APIS: List<String> = listOf(
    "user-api",
    "times-up-api",
    "times-up-api-blood",
    "fitness-api",
    "sloan-api",
    "radio-api",
    "calendar-sync-api",
)

internal class PgUpgradeDeps(
    val env: Map<String, String> = System.getenv(),
    val docker: (List<String>, Map<String, String>) -> ProcResult = { args, env ->
        runCapture(null, listOf("docker") + args, env = env, timeoutSeconds = 120)
    },
    val wsl: (List<String>) -> ProcResult = { args -> runCapture(null, args, timeoutSeconds = 120) },
    val httpStatus: (String) -> Int = ::pgRealHttpStatus,
    val sleepMillis: (Long) -> Unit = { Thread.sleep(it) },
    val now: () -> Instant = { Instant.now() },
    val isWindows: Boolean = System.getProperty("os.name").lowercase().contains("win"),
)

private val PG_HTTP_CLIENT: HttpClient = HttpClient.newBuilder()
    .followRedirects(HttpClient.Redirect.NORMAL)
    .connectTimeout(Duration.ofSeconds(10))
    .build()

internal fun pgRealHttpStatus(path: String): Int = try {
    val request = HttpRequest.newBuilder(URI.create(PG_GATEWAY + path))
        .timeout(Duration.ofSeconds(10))
        .GET()
        .build()
    PG_HTTP_CLIENT.send(request, HttpResponse.BodyHandlers.discarding()).statusCode()
} catch (_: Exception) {
    0
}

internal fun pgDocker(deps: PgUpgradeDeps, args: List<String>, check: Boolean = false): String {
    val result = deps.docker(args, deps.env)
    if (check && result.code != 0) {
        error("docker ${args.joinToString(" ")} failed: ${result.stderr.trim()}")
    }
    return result.stdout
}

internal fun pgSuperuser(deps: PgUpgradeDeps): String {
    val env = pgDocker(
        deps,
        listOf("inspect", "deploy-postgres-1", "--format", "{{range .Config.Env}}{{println .}}{{end}}"),
    )
    for (line in env.lineSequence()) {
        if (line.startsWith("POSTGRES_USER=")) return line.substringAfter("=")
    }
    return "postgres"
}

internal fun pgScalar(deps: PgUpgradeDeps, db: String, user: String, sql: String): String {
    val args = listOf("psql", "-U", user, "-d", db, "-t", "-A", "-c", sql)
    if (deps.isWindows) {
        val quoted = args.joinToString(" ") { shellQuote(it) }
        val command = "export DOCKER_HOST=${deps.env["DOCKER_HOST"].orEmpty()}; " +
            "docker exec deploy-postgres-1 $quoted"
        val viaWsl = deps.wsl(listOf("wsl", "-d", "Ubuntu", "-e", "bash", "-c", command))
        if (viaWsl.stdout.trim().isNotEmpty()) return viaWsl.stdout.trim()
    }
    val out = pgDocker(deps, listOf("exec", "deploy-postgres-1") + args).trim()
    if (out.isEmpty()) {
        error(
            "psql returned nothing (db='$db', sql='$sql'); docker exec is " +
                "producing empty output on this host, so this is a failure, not a zero",
        )
    }
    return out
}

internal fun pgExactRowCounts(deps: PgUpgradeDeps, db: String, user: String): Map<String, Long> {
    val tables = pgScalar(
        deps,
        db,
        user,
        "select table_name from information_schema.tables " +
            "where table_schema='public' order by table_name;",
    )
    val counts = LinkedHashMap<String, Long>()
    for (line in tables.lineSequence()) {
        val trimmed = line.trim()
        if (trimmed.isEmpty()) continue
        val name = trimmed.trim('"')
        val out = pgScalar(deps, db, user, "select count(*) from \"$trimmed\";")
        if (out.isNotEmpty() && out.all { it.isDigit() }) counts[name] = out.toLong()
    }
    return counts
}

internal fun pgCollect(deps: PgUpgradeDeps, user: String, dbs: List<String>): Map<String, Map<String, Long>> {
    val counts = LinkedHashMap<String, Map<String, Long>>()
    for (db in dbs) counts[db] = pgExactRowCounts(deps, db, user)
    return counts
}

@Suppress("UNUSED_PARAMETER")
internal fun pgWaitForApis(deps: PgUpgradeDeps, user: String, budgetSeconds: Long = 180): List<String> {
    val deadline = System.nanoTime() + budgetSeconds * 1_000_000_000L
    while (System.nanoTime() < deadline) {
        if (deps.httpStatus("/user-api/healthz") == 200) break
        deps.sleepMillis(5000)
    }
    val down = mutableListOf<String>()
    for (api in PG_APIS) {
        val state = pgDocker(
            deps,
            listOf("inspect", "deploy-$api-1", "--format", "{{.State.Status}}"),
        ).trim()
        if (state != "running") down += "$api=${state.ifEmpty { "missing" }}"
    }
    return down
}

internal fun pgRecordSnapshot(
    deps: PgUpgradeDeps,
    root: File,
    user: String,
    version: String,
    dbs: List<String>,
    force: Boolean,
): Int {
    val snapshot = pgSnapshotFile(root)
    if (snapshot.exists() && !force) {
        println(
            "  refusing to overwrite the existing floor at $snapshot.\n" +
                "  Re-run with --force if the live data is verified good and the " +
                "floor is genuinely meant to move.",
        )
        return 1
    }
    pgWriteSnapshot(snapshot, pgCollect(deps, user, dbs), version, pgLoadSnapshotCounts(snapshot), deps.now())
    println("\nsnapshot written to $snapshot for: ${dbs.joinToString(", ")}")
    return 0
}

internal fun pgCheckOneDb(db: String, counts: Map<String, Long>?, want: Map<String, Long>?): String? {
    if (counts == null) {
        println("  ${db.padEnd(8)} *** MISSING (in the floor, absent from the cluster)")
        return "$db: recorded in the floor but absent from the cluster"
    }
    if (want == null) {
        println("  ${db.padEnd(8)} NOT CHECKED (no snapshot; record one with --write-snapshot)")
        return "$db: no snapshot recorded, row loss not checked"
    }
    if (want.isEmpty()) {
        println("  ${db.padEnd(8)} NOT CHECKED (floor records no tables for this database)")
        return "$db: floor records no tables, row loss not checked"
    }
    val lost = want.entries.filter { (table, count) -> (counts[table] ?: 0L) < count }
    val gained = counts.entries.count { (table, count) -> count > (want[table] ?: 0L) }
    if (lost.isNotEmpty()) {
        val detail = lost.joinToString(", ") { (table, count) -> "$table $count->${counts[table] ?: 0L}" }
        println("  ${db.padEnd(8)} *** LOST in ${lost.size} table(s): $detail")
        return "$db: rows LOST in ${lost.size} table(s): $detail"
    }
    println("  ${db.padEnd(8)} no loss across ${counts.size} tables (+$gained grew)")
    return null
}

internal fun pgCheckRows(deps: PgUpgradeDeps, root: File, user: String, dbs: List<String>): List<String> {
    val snapshotPath = pgSnapshotFile(root)
    val snapshot = pgLoadSnapshotCounts(snapshotPath)
    val prov = pgSnapshotProvenance(snapshotPath)
    println("\n=== row counts per table vs snapshot (any loss fails, growth is fine) ===")
    if (prov.isNotEmpty()) {
        println(
            "  floor recorded ${prov["captured_at"] ?: "?"} " +
                "from server ${prov["server_version"] ?: "?"}",
        )
    }
    val live = pgCollect(deps, user, dbs)
    val failures = mutableListOf<String>()
    for (db in (live.keys + snapshot.keys).toSortedSet()) {
        val line = pgCheckOneDb(db, live[db], snapshot[db])
        if (line != null) failures += line
    }
    return failures
}

internal fun pgCheckRoutes(deps: PgUpgradeDeps): List<String> {
    println("\n=== routes ===")
    val failures = mutableListOf<String>()
    for (path in PG_ROUTES) {
        val code = deps.httpStatus(path)
        if (code != 200) failures += "$path -> $code"
        println("  ${path.padEnd(26)} -> $code")
    }
    return failures
}

internal fun pgCheckBoot(deps: PgUpgradeDeps): List<String> {
    println("\n=== boot failures ===")
    val failures = mutableListOf<String>()
    for (api in PG_APIS) {
        if ("boot_failed" in pgDocker(deps, listOf("logs", "deploy-$api-1"))) {
            failures += "$api logged boot_failed"
            println("  $api logged boot_failed")
        }
    }
    println("  (nothing listed = clean)")
    return failures
}

internal fun runPgUpgradeCheck(root: File, args: List<String>, deps: PgUpgradeDeps = PgUpgradeDeps()): Int {
    if (deps.env["DOCKER_HOST"].isNullOrEmpty()) {
        System.err.println("DOCKER_HOST is not set; point it at the deploy tunnel")
        return 1
    }
    val user = pgSuperuser(deps)
    println("superuser: $user")
    val version = pgScalar(deps, "postgres", user, "show server_version;")
    println("server_version: $version")
    val dbs = pgScalar(deps, "postgres", user, PG_DATABASES_SQL)
        .split(Regex("\\s+"))
        .filter { it.isNotEmpty() }
        .distinct()
        .sorted()
        .ifEmpty { listOf("users") }
    if ("--write-snapshot" in args) {
        return pgRecordSnapshot(deps, root, user, version, dbs, "--force" in args)
    }
    val failures = mutableListOf<String>()
    if (!version.startsWith("18")) failures += "expected PostgreSQL 18, found $version"
    failures += pgCheckRows(deps, root, user, dbs)
    val down = pgWaitForApis(deps, user)
    if (down.isNotEmpty()) failures += "containers not running: ${down.joinToString(", ")}"
    failures += pgCheckRoutes(deps)
    failures += pgCheckBoot(deps)
    println()
    if (failures.isNotEmpty()) {
        println("RESULT: PROBLEMS FOUND")
        failures.forEach { println("  - $it") }
        return 2
    }
    println("RESULT: upgrade verified - no row loss in any table, all routes 200")
    return 0
}
