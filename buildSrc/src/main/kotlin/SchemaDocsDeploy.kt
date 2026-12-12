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

private val CONTAINER_ID = Regex("[0-9a-f]{12,64}")

/**
 * True when the newest schema-docs run container exited 0. The runner exits
 * non-zero iff any database failed, so its exit code is the verdict; compose
 * wrapping the run is what makes the deploy-level code unreliable. (Reading
 * full container logs here would deadlock the captured-output helper: the
 * logs exceed a Windows pipe buffer.)
 */
private fun Project.runContainerSucceeded(runEnv: Map<String, String>): Boolean {
    val (psCode, psOut) = runProcess(
        composeLine(composeCommand(), listOf("--profile", "tools", "ps", "-a", "-q", "schema-docs")),
        env = runEnv,
        timeoutSeconds = 60,
    )
    // Captured output merges stderr, so compose warnings can trail the IDs:
    // keep only lines that look like container IDs and take the newest.
    val container = psOut.lines().map { it.trim() }.lastOrNull { it.matches(CONTAINER_ID) } ?: return false
    val (inspectCode, inspectOut) = runProcess(
        listOf("docker", "inspect", "-f", "{{.State.ExitCode}}", container),
        env = runEnv,
        timeoutSeconds = 60,
    )
    runProcess(listOf("docker", "rm", "-f", container), env = runEnv, timeoutSeconds = 60)
    return inspectCode == 0 && inspectOut.trim() == "0"
}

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
        listOf("--profile", "tools", "run", "-T", "-e", "S3_ENDPOINT=$endpoint", "schema-docs"),
    )
    println("==> regenerating schema docs")
    // Streamed, not captured: the runner logs hundreds of lines, more than a
    // pipe buffer, so a wait-then-read capture deadlocks against the timeout.
    // Compose can also exit non-zero after a clean runner exit under this
    // non-TTY parent, so success is the runner's own done line (checked in
    // the kept run container's logs), not the exit code alone.
    val (code, _) = runProcess(command, env = runEnv, inherit = true, timeoutSeconds = 600)
    val regenerated = code == 0 || runContainerSucceeded(runEnv)
    if (!regenerated) {
        println(
            "WARNING: schema-docs regeneration failed (code $code); docs may be stale. " +
                "Re-run manually: docker compose --profile tools run --rm schema-docs",
        )
    }
}
