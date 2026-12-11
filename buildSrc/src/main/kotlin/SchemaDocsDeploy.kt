package workbench

import org.gradle.api.Project

/** In-network store endpoint for the schema-docs runner container. */
internal fun schemaDocsEndpoint(seedEnv: Map<String, String>): String {
    val endpoint = seedEnv["S3_ENDPOINT"]?.trim().orEmpty()
    if (endpoint.isEmpty()) return ""
    val host = runCatching { java.net.URI(endpoint).host }.getOrNull().orEmpty()
    return if (host in setOf("127.0.0.1", "localhost", "::1")) "http://seaweedfs:8333" else endpoint
}

/**
 * Whether a deploy should regenerate the schema docs afterwards: only when a
 * bucket is configured, auto-run is not disabled, and the deploy included an
 * API service (or was a bare deploy of everything) — i.e. migrations may have
 * run. Static-only deploys cannot change any schema.
 */
internal fun schemaDocsAutoRun(
    services: List<String>,
    apiServices: Set<String>,
    seedEnv: Map<String, String>,
): Boolean {
    if (seedEnv["S3_BUCKET"]?.trim().isNullOrEmpty()) return false
    if (seedEnv["SCHEMA_DOCS_AUTO"]?.trim() == "0") return false
    return services.isEmpty() || services.any { it in apiServices }
}

/**
 * Regenerate the schema docs after a successful deploy (see
 * [schemaDocsAutoRun]). The docs are a derived view, so a failure warns
 * loudly but never fails the deploy that already succeeded.
 */
private val DONE_CLEAN = Regex("\"msg\": \"done\"[^\n]*\"failed\": \"\"")

fun Project.runSchemaDocsAfterDeploy(services: List<String>, env: Map<String, String>, seedEnv: Map<String, String>) {
    if (!schemaDocsAutoRun(services, apiJars.paths.keys, seedEnv)) {
        println("==> schema-docs skipped (no API service deployed, no bucket, or SCHEMA_DOCS_AUTO=0)")
        return
    }
    val endpoint = schemaDocsEndpoint(seedEnv)
    val runEnv = env.toMutableMap()
    runEnv["S3_ENDPOINT"] = endpoint
    val command = composeLine(
        composeCommand(),
        listOf("--profile", "tools", "run", "--rm", "-T", "-e", "S3_ENDPOINT=$endpoint", "schema-docs"),
    )
    println("==> regenerating schema docs")
    // Captured, not inherited: compose can exit non-zero after a clean runner
    // exit (bake/attach quirks under a non-TTY parent), so success is the
    // runner's own done line with no failed databases, not the exit code alone.
    val (code, output) = runProcess(command, env = runEnv, timeoutSeconds = 600)
    output.lines().forEach { println(it) }
    val regenerated = code == 0 || DONE_CLEAN.containsMatchIn(output)
    if (!regenerated) {
        println(
            "WARNING: schema-docs regeneration failed (code $code); docs may be stale. " +
                "Re-run manually: docker compose --profile tools run --rm schema-docs",
        )
    }
}
