package workbench

/*
 * SeaweedFS S3 credential validation shared by deploy validation and tests.
 * Compose interpolates the access/secret pair straight into the inline
 * s3.json config, so values that break JSON are rejected before deploy.
 */

private val SEAWEEDFS_CREDENTIAL_CHARS = Regex("^[A-Za-z0-9._~+/=-]+$")

/**
 * The compose SeaweedFS config interpolates these values straight into a JSON
 * string, so reject quotes, backslashes, whitespace, and newlines before the
 * store starts with malformed s3.json and rejects every request. Empty values
 * fall back to the compose defaults, matching `${VAR:-default}`.
 */
fun validateSeaweedfsCredentials(env: Map<String, String>) {
    val access = env["S3_ACCESS_KEY"]?.takeIf { it.isNotEmpty() } ?: "workbench"
    val secret = env["S3_SECRET_KEY"]?.takeIf { it.isNotEmpty() } ?: "workbench-secret"
    for ((name, value) in listOf("S3_ACCESS_KEY" to access, "S3_SECRET_KEY" to secret)) {
        if (!SEAWEEDFS_CREDENTIAL_CHARS.matches(value)) {
            error("$name must be URL-safe (letters, digits, and ._~+/=- only)")
        }
    }
}
