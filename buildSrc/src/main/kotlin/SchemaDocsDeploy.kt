package workbench

import org.gradle.api.Project

/** In-network store endpoint for the schema-docs runner. */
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
 * Regenerate the schema docs after a successful deploy, in-process (the old
 * compose runner service is gone). Generation runs on the host, so it needs
 * a reachable Postgres: the loopback-published compose port (127.0.0.1:15432,
 * forwarded over the SSH tunnel on remote deploys) is the default;
 * POSTGRES_HOST/POSTGRES_PORT override it. On any failure this warns loudly
 * but never fails the deploy that already succeeded — the docs are a derived
 * view, so stale pages are the worst outcome.
 */
fun Project.runSchemaDocsAfterDeploy(services: List<String>, env: Map<String, String>, seedEnv: Map<String, String>) {
    if (!schemaDocsAutoRun(services, apiJars.paths.keys, seedEnv)) {
        println("==> schema-docs skipped (no API service deployed, no bucket, or SCHEMA_DOCS_AUTO=0)")
        return
    }
    // Generation runs on this host now (no runner container), so S3_ENDPOINT
    // is the host-reachable store endpoint as seeded, not the compose-network
    // rewrite the container used.
    val runEnv = seedEnv.toMutableMap()
    runEnv["S3_ENDPOINT"] = seedEnv["S3_ENDPOINT"]?.trim().orEmpty()
    try {
        val explorerFiles = schemaExplorerFiles(rootDir)
        val code = runSchemaDocsGeneration(loadSchemaDocsConfig(runEnv), explorerFiles)
        if (code != 0) {
            println(
                "WARNING: schema-docs regeneration failed (code $code); docs may be stale. " +
                    "Re-run manually: ./gradlew schemaDocs",
            )
        }
    } catch (error: Exception) {
        println(
            "WARNING: schema-docs regeneration failed (${error.message}); docs may be stale. " +
                "Re-run manually: ./gradlew schemaDocs",
        )
    }
}
