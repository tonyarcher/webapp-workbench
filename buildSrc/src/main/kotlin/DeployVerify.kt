package workbench

import org.gradle.api.Project

/*
 * Post-deploy verification for `gradle deploy`: a green compose up does not
 * prove the gateway is serving the new bundle. Fetch each deployed static
 * app's index, bundle, and service worker and compare them against the local
 * dist: same asset hash, same stamped SW version, and the build badge equals
 * HEAD's rev-list count. DEPLOY_VERIFY=0 skips (offline runs).
 */

private const val VERIFY_ATTEMPTS = 5
private const val VERIFY_RETRY_MS = 2000L
private const val VERIFY_TIMEOUT_MS = 15000

private val ASSET_PATTERN: Regex = Regex("assets/index-[A-Za-z0-9_-]+\\.js")
private val SW_VERSION_PATTERN: Regex = Regex("const VERSION = '([^']+)'")

internal fun assetName(text: String): String? = ASSET_PATTERN.find(text)?.value

internal fun swVersion(text: String): String? = SW_VERSION_PATTERN.find(text)?.groupValues?.get(1)

internal fun gatewayBaseUrl(envValues: Map<String, String>, forceLocal: Boolean): String {
    if (forceLocal) return "http://localhost"
    val hosts = (envValues["TLS_HOSTS"] ?: "").replace(",", " ").split(Regex("\\s+")).filter { it.isNotEmpty() }
    val first = hosts.firstOrNull()
    return if (first != null) "https://$first" else "http://localhost"
}

fun shouldVerifyDeploy(tokens: Set<String>): Boolean =
    listOf("down", "status", "build-only", "help").none { it in tokens }

internal fun verifyAppFailures(
    appId: String,
    basePath: String,
    distDir: java.io.File?,
    baseUrl: String,
    buildNumber: String?,
    fetch: (String, Boolean) -> String?,
    sleep: (Long) -> Unit = { Thread.sleep(it) },
): List<String> {
    if (basePath.isEmpty()) return emptyList()
    if (distDir == null) return listOf("$appId: no local dist found to compare against")
    val insecure = baseUrl.startsWith("https://")
    val root = baseUrl.trimEnd('/') + "/" + basePath.trim('/')
    var index: String? = null
    for (attempt in 0 until VERIFY_ATTEMPTS) {
        index = fetch("$root/", insecure)
        if (index != null) break
        if (attempt < VERIFY_ATTEMPTS - 1) sleep(VERIFY_RETRY_MS)
    }
    if (index == null) return listOf("$appId: index unreachable at $root/")
    val servedAsset = assetName(index)
    val localAsset = assetName(java.io.File(distDir, "index.html").readText())
        ?: return listOf("$appId: local dist index references no hashed JS asset")
    if (servedAsset != localAsset) {
        return listOf("$appId: served asset $servedAsset != local $localAsset (stale deploy?)")
    }
    val failures = mutableListOf<String>()
    if (buildNumber != null) {
        val bundle = fetch("$root/$servedAsset", insecure)
        if (bundle == null) {
            failures.add("$appId: bundle fetch failed")
        } else if (!bundle.contains("#$buildNumber")) {
            failures.add("$appId: bundle build badge is not #$buildNumber (stale deploy?)")
        }
    }
    val swFile = java.io.File(distDir, "sw.js")
    if (swFile.isFile) {
        val expected = swVersion(swFile.readText())
        val served = swVersion(fetch("$root/sw.js", insecure) ?: "")
        if (served != expected) {
            failures.add("$appId: served sw version $served != local $expected")
        }
    }
    return failures
}

internal fun httpGetDeploy(url: String, insecure: Boolean): String? = try {
    val connection = (java.net.URI.create(url).toURL().openConnection() as java.net.HttpURLConnection).apply {
        connectTimeout = VERIFY_TIMEOUT_MS
        readTimeout = VERIFY_TIMEOUT_MS
        setRequestProperty("User-Agent", "deploy-verify")
        if (insecure) {
            val context = javax.net.ssl.SSLContext.getInstance("TLS").apply {
                init(
                    null,
                    arrayOf(object : javax.net.ssl.X509TrustManager {
                        override fun checkClientTrusted(
                            chain: Array<out java.security.cert.X509Certificate>,
                            authType: String,
                        ) = Unit
                        override fun checkServerTrusted(
                            chain: Array<out java.security.cert.X509Certificate>,
                            authType: String,
                        ) = Unit
                        override fun getAcceptedIssuers(): Array<java.security.cert.X509Certificate> = emptyArray()
                    }),
                    java.security.SecureRandom(),
                )
            }
            (this as javax.net.ssl.HttpsURLConnection).apply {
                sslSocketFactory = context.socketFactory
                hostnameVerifier = javax.net.ssl.HostnameVerifier { _, _ -> true }
            }
        }
    }
    if (connection.responseCode != 200) {
        null
    } else {
        connection.inputStream.bufferedReader().readText()
    }
} catch (_: Exception) {
    null
}

private fun Project.findDist(appId: String): java.io.File? {
    val candidates = listOf(
        file("apps/$appId/dist"),
        file("apps/$appId/app/dist"),
    )
    return candidates.firstOrNull { java.io.File(it, "index.html").isFile }
}

private fun Project.readDeployDotenv(): Map<String, String> {
    val envFile = file("deploy/.env")
    if (!envFile.isFile) return emptyMap()
    val values = mutableMapOf<String, String>()
    envFile.readLines().forEach { line -> dotenvLine(line)?.let { (key, value) -> values[key] = value } }
    return values
}

/** App tokens from the deploy line (flags and passthrough excluded). */
fun Project.deployAppTokens(): List<String> = deployTokens().filterNot { it in deployFlagTokens || it.startsWith("-") }

/** Run post-deploy checks; returns the failures (empty when all pass or skipped). */
fun Project.verifyDeployed(): List<String> {
    if (System.getenv("DEPLOY_VERIFY") == "0") {
        println("==> post-deploy verification skipped (DEPLOY_VERIFY=0)")
        return emptyList()
    }
    val tokens = deployAppTokens()
    val wanted: List<String> = if (tokens.isEmpty()) {
        appMappings.filterValues { it.basePath.isNotEmpty() }.keys.toList()
    } else {
        tokens.flatMap { token ->
            try {
                resolveAppName(token).filter { it in appMappings }
            } catch (_: IllegalStateException) {
                emptyList()
            }
        }.distinct()
    }
    val forceLocal = deployHas("local") ||
        (System.getenv("DEPLOY_TARGET") ?: "").lowercase() == "local"
    val baseUrl = gatewayBaseUrl(readDeployDotenv(), forceLocal)
    val (code, output) = runProcess(listOf("git", "rev-list", "--count", "HEAD"), timeoutSeconds = 30)
    val buildNumber = output.trim().takeIf { code == 0 && it.all(Char::isDigit) }
    val failures = wanted.flatMap { appId ->
        val entry = appMappings.getValue(appId)
        verifyAppFailures(appId, entry.basePath, findDist(appId), baseUrl, buildNumber, ::httpGetDeploy)
    }
    if (failures.isEmpty()) {
        println("==> post-deploy verification passed (${wanted.size} app(s) at $baseUrl)")
    }
    return failures
}
