package workbench

import org.gradle.api.Project

/*
 * CI linter installer: download the verify task's binary tools from their
 * GitHub releases into TOOL_DIR. Ported from the inline Python heredoc that
 * used to live in .github/workflows/ci.yml. Asset matching is a
 * case-insensitive glob (hadolint reports "hadolint-linux-x86_64" but serves
 * "hadolint-Linux-x86_64"), checksum/signature sidecars are never candidates,
 * and the GitHub token is sent only to api.github.com — asset downloads are
 * unauthenticated because a forwarded Authorization header makes pre-signed
 * storage URLs reject the request ("Only one auth mechanism allowed").
 */

data class LinterDownload(val repo: String, val binary: String, val pattern: String)

val LINTER_DOWNLOADS: List<LinterDownload> = listOf(
    LinterDownload("mvdan/sh", "shfmt", "shfmt_*_linux_amd64"),
    LinterDownload("pinterest/ktlint", "ktlint", "ktlint"),
    LinterDownload("tamasfe/taplo", "taplo", "taplo-linux-x86_64*"),
    LinterDownload("hadolint/hadolint", "hadolint", "hadolint-linux-x86_64*"),
    // The verify task's repo-wide scans. gitleaks ships a tarball rather than
    // a bare binary; osv-scanner ships a bare binary.
    LinterDownload("gitleaks/gitleaks", "gitleaks", "gitleaks_*_linux_x64.tar.gz"),
    LinterDownload("google/osv-scanner", "osv-scanner", "osv-scanner_linux_amd64"),
)

private val NOT_A_BINARY_SUFFIXES: List<String> =
    listOf(".sha256", ".sha256sum", ".asc", ".sig", ".txt", ".pem", ".sbom")

/** Case-insensitive fnmatch for the asset patterns above (only * and ? are special). */
internal fun globMatches(pattern: String, name: String): Boolean {
    val regex = StringBuilder()
    for (char in pattern) {
        when (char) {
            '*' -> regex.append(".*")
            '?' -> regex.append(".")
            else -> regex.append(Regex.escape(char.toString()))
        }
    }
    return Regex("(?i)^" + regex.toString() + "$").matches(name)
}

/** First (name, url) asset matching the glob, skipping checksums and signatures. */
internal fun selectAsset(assets: List<Pair<String, String>>, pattern: String): Pair<String, String>? =
    assets.firstOrNull { (name, _) ->
        NOT_A_BINARY_SUFFIXES.none { name.endsWith(it) } && globMatches(pattern, name)
    }

/** Extract one named member from a .tar.gz blob, or null when it holds no such member. */
internal fun extractTarGzMember(blob: ByteArray, binary: String): ByteArray? {
    val input = java.util.zip.GZIPInputStream(blob.inputStream())
    input.use { stream ->
        val buffer = ByteArray(512)
        while (true) {
            val read = stream.read(buffer)
            if (read < 512) return null
            val name = String(buffer, 0, 100, Charsets.UTF_8).trimEnd('\u0000')
            if (name.isEmpty()) return null
            val sizeText = String(buffer, 124, 12, Charsets.UTF_8).trim().trimEnd('\u0000')
            val size = sizeText.toLongOrNull(8) ?: return null
            if (name == binary) {
                val out = java.io.ByteArrayOutputStream()
                var remaining = size
                val chunk = ByteArray(8192)
                while (remaining > 0) {
                    val n = stream.read(chunk, 0, minOf(chunk.size.toLong(), remaining).toInt())
                    if (n < 0) break
                    out.write(chunk, 0, n)
                    remaining -= n
                }
                return out.toByteArray()
            }
            var remaining = size
            val blocks = (size + 511) / 512
            var toSkip = blocks * 512
            while (toSkip > 0) {
                val n = stream.skip(toSkip)
                if (n <= 0) {
                    if (stream.read() < 0) return null
                    toSkip--
                } else {
                    toSkip -= n
                }
            }
            remaining = remaining
        }
    }
}

private fun httpGetBytes(url: String, token: String?): ByteArray {
    var current = url
    var auth: String? = token
    repeat(11) { attempt ->
        val connection = (java.net.URI.create(current).toURL().openConnection() as java.net.HttpURLConnection).apply {
            instanceFollowRedirects = false
            connectTimeout = 30000
            readTimeout = 120000
            setRequestProperty("User-Agent", "webapp-workbench-ci")
            if (auth != null && java.net.URI.create(current).host == "api.github.com") {
                setRequestProperty("Authorization", "Bearer $auth")
            }
        }
        val code = connection.responseCode
        if (code in 300..399) {
            val location = connection.getHeaderField("Location") ?: error("redirect without Location from $current")
            val next = java.net.URI.create(current).resolve(location).toString()
            // The token never follows a redirect off api.github.com.
            if (java.net.URI.create(next).host != "api.github.com") auth = null
            current = next
            return@repeat
        }
        check(code == 200) { "GET $current failed with HTTP $code" }
        return connection.inputStream.readBytes()
    }
    error("too many redirects fetching $url")
}

private fun makeExecutable(file: java.io.File) {
    file.setExecutable(true, false)
    val view = java.nio.file.Files.getFileAttributeView(
        file.toPath(),
        java.nio.file.attribute.PosixFileAttributeView::class.java,
    ) ?: return
    val perms = java.nio.file.attribute.PosixFilePermissions.fromString("rwxr-xr-x")
    view.setPermissions(perms)
}

/** Download every linter in LINTER_DOWNLOADS into TOOL_DIR; fails naming the gap. */
fun Project.installLinters() {
    val toolDirPath = System.getenv("TOOL_DIR") ?: error("TOOL_DIR is not set")
    val toolDir = java.io.File(toolDirPath)
    toolDir.mkdirs()
    val token = System.getenv("GITHUB_TOKEN")?.orNullIfEmpty()
    for (download in LINTER_DOWNLOADS) {
        val releaseText = httpGetBytes(
            "https://api.github.com/repos/${download.repo}/releases/latest",
            token,
        ).decodeToString()
        val release = groovy.json.JsonSlurper().parseText(releaseText) as? Map<*, *>
            ?: error("${download.repo}: release response was not an object")
        val tag = release["tag_name"]?.toString() ?: "?"
        val rawAssets = release["assets"] as? List<*> ?: emptyList<Any>()
        val assets = rawAssets.mapNotNull { entry ->
            val asset = entry as? Map<*, *> ?: return@mapNotNull null
            val name = asset["name"]?.toString() ?: return@mapNotNull null
            val assetUrl = asset["browser_download_url"]?.toString() ?: return@mapNotNull null
            name to assetUrl
        }
        val asset = selectAsset(assets, download.pattern)
            ?: error(
                "${download.repo} $tag ships no asset matching ${download.pattern}. " +
                    "It has: ${assets.joinToString(", ") { it.first }}",
            )
        var blob = httpGetBytes(asset.second, null)
        if (asset.first.endsWith(".tar.gz")) {
            blob = extractTarGzMember(blob, download.binary)
                ?: error("${asset.first} holds no ${download.binary} member")
        } else if (asset.first.endsWith(".gz")) {
            blob = java.util.zip.GZIPInputStream(blob.inputStream()).use { it.readBytes() }
        }
        val destination = java.io.File(toolDir, download.binary)
        destination.writeBytes(blob)
        makeExecutable(destination)
        println("${download.repo} $tag -> $destination")
    }
}

private fun String?.orNullIfEmpty(): String? = this?.takeIf { it.isNotEmpty() }
