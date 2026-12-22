package workbench

import org.gradle.api.Project

/*
 * Publishing static app assets to the S3-compatible store: bucket creation,
 * dist/ mirroring, and the rendered index.html upload. Split from S3Support so
 * each file stays under the repo's line ceiling; command builders and seed
 * parsing live there, the process-running publish lives here.
 */

/** The store credentials: S3_ACCESS_KEY/S3_SECRET_KEY. */
private fun storeCredentials(env: Map<String, String>): Pair<String, String> {
    val access = env["S3_ACCESS_KEY"]?.trim().orEmpty()
    val secret = env["S3_SECRET_KEY"]?.trim().orEmpty()
    return access to secret
}

/** The alias `mc` is given the store under; the name is local to one publish run. */
private const val MC_ALIAS: String = "workbench"

/**
 * Hard cap for one object-store command. A hung store (SeaweedFS with a stalled
 * filer gRPC connection) otherwise blocks the deploy forever: `mc mb` waits on
 * a socket with no timeout of its own.
 */
internal const val S3_COMMAND_TIMEOUT_SECONDS: Long = 300

/**
 * Error line for a failed store step. A killed command gets a distinct
 * timeout message, because its captured output is usually empty and the
 * generic "failed:" line would hide why the deploy stopped.
 */
internal fun s3StepError(step: String, code: Int, output: String): String {
    val detail = output.trim()
    if (code != PROCESS_TIMEOUT_EXIT) return "$step failed: $detail"
    val suffix = if (detail.isEmpty()) "" else " ($detail)"
    return "$step timed out after ${S3_COMMAND_TIMEOUT_SECONDS}s (object store unresponsive)$suffix"
}

/**
 * One store command, always bounded by S3_COMMAND_TIMEOUT_SECONDS. A timeout
 * keeps the command and any partial client output, so the error names what
 * hung instead of only "timed out".
 */
private fun Project.runS3Process(command: List<String>, env: Map<String, String> = emptyMap()): Pair<Int, String> {
    val (code, output) = runProcess(command, env = env, timeoutSeconds = S3_COMMAND_TIMEOUT_SECONDS)
    if (code != PROCESS_TIMEOUT_EXIT) return code to output
    val trace = "command: ${command.joinToString(" ")}"
    val partial = output.trim()
    return code to if (partial.isEmpty()) trace else "$trace; output: $partial"
}

/**
 * Create the store bucket, then mirror an app's dist/ into it, gated on
 * S3_BUCKET. Before uploading, renders the document's `#app-config` block with
 * the app's API origin and uploads that rendered document over Vite's raw
 * index.html (which ships the same-origin `""` default), so the built dist/
 * stays host-independent. Prefers the AWS CLI and falls back to the `mc` S3
 * client, so a host with either one can publish without the other. The bucket
 * is created here rather than by a compose seeder, so the publish and the
 * store stay on the same credentials and there is no second image to keep in
 * sync.
 */
fun Project.publishAppAssets(env: Map<String, String>, app: S3App) {
    val bucket = env["S3_BUCKET"]?.trim().orEmpty()
    if (bucket.isEmpty()) {
        println("==> S3 publish skipped (S3_BUCKET not set)")
        return
    }
    val key = s3KeyPrefix(env["S3_PREFIX"].orEmpty(), app.basePath)
    val endpoint = env["S3_ENDPOINT"]?.trim().orEmpty()
    val html = file("${app.distDir}/index.html").readText()
    requireAssetsFitBase(app.id, app.basePath, html)
    val rendered = renderAppConfig(html, app.apiBase, app.identityBase)
    val renderedFile = java.io.File.createTempFile("app-config-", ".html").also { it.writeText(rendered) }
    try {
        val (mcAccess, mcSecret) = storeCredentials(env)
        val mcCreds = endpoint.isNotBlank() && mcAccess.isNotBlank() && mcSecret.isNotBlank()
        when (publishTool(System.getenv("PATH"), System.getProperty("os.name"), mcCreds)) {
            PublishTool.AWS -> {
                // `aws s3 mb` is not idempotent; an owned bucket is not an error.
                val (mbCode, mbOut) = runS3Process(s3MakeBucketCommand(bucket, endpoint))
                if (mbCode != 0 && !alreadyOwnsBucket(mbOut)) {
                    error(s3StepError("S3 bucket create", mbCode, mbOut))
                }
                val (code, out) = runS3Process(s3SyncCommand(bucket, key, app.distDir, endpoint))
                if (code != 0) error(s3StepError("S3 publish", code, out))
                val (cpCode, cpOut) = runS3Process(s3CopyCommand(bucket, key, renderedFile.absolutePath, endpoint))
                if (cpCode != 0) error(s3StepError("S3 document publish", cpCode, cpOut))
            }

            PublishTool.MC -> {
                if (!mcCreds) {
                    error("mc publish needs S3_ENDPOINT plus S3_ACCESS_KEY/S3_SECRET_KEY")
                }
                val hostEnv = mcHostEnv(MC_ALIAS, endpoint, mcAccess, mcSecret)
                val (mbCode, mbOut) = runS3Process(mcMakeBucketCommand(MC_ALIAS, bucket), env = hostEnv)
                if (mbCode != 0) error(s3StepError("S3 bucket create", mbCode, mbOut))
                val (code, out) = runS3Process(mcMirrorCommand(MC_ALIAS, bucket, key, app.distDir), env = hostEnv)
                if (code != 0) error(s3StepError("S3 publish", code, out))
                val (cpCode, cpOut) = runS3Process(
                    mcCopyCommand(MC_ALIAS, bucket, key, renderedFile.absolutePath),
                    env = hostEnv,
                )
                if (cpCode != 0) error(s3StepError("S3 document publish", cpCode, cpOut))
            }

            PublishTool.NONE ->
                error("no S3 publish tool on PATH: install the AWS CLI (`aws`) or the `mc` S3 client")
        }
    } finally {
        renderedFile.delete()
    }
    val via = if (endpoint.isEmpty()) "" else " (endpoint $endpoint)"
    println("==> published ${app.distDir} -> s3://$bucket/$key$via")
}
