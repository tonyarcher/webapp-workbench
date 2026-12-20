package siloapi.feeds

import java.net.URI

internal fun canonicalFeedUrl(raw: String): String {
    val trimmed = raw.trim()
    val uri = runCatching { URI(trimmed) }.getOrNull() ?: return trimmed
    val scheme = uri.scheme?.lowercase() ?: return trimmed
    val host = uri.host?.lowercase() ?: return trimmed
    if (!isSupportedScheme(scheme)) return trimmed
    val port = normalizePort(scheme, uri.port)
    val path = normalizePath(uri.rawPath)
    val query = uri.rawQuery?.let { "?$it" } ?: ""
    return runCatching { URI(scheme, uri.rawUserInfo, host, port, path, null, null).toString() + query }
        .getOrDefault(trimmed)
}

private const val HTTP_DEFAULT_PORT = 80
private const val HTTPS_DEFAULT_PORT = 443

private fun isSupportedScheme(scheme: String): Boolean = scheme == "http" || scheme == "https"

private fun normalizePort(scheme: String, port: Int): Int = when {
    port < 0 -> -1
    scheme == "http" && port == HTTP_DEFAULT_PORT -> -1
    scheme == "https" && port == HTTPS_DEFAULT_PORT -> -1
    else -> port
}

private fun normalizePath(rawPath: String?): String {
    val value = rawPath?.takeIf { it.isNotEmpty() } ?: ""
    val collapsed = value.replace(Regex("/+"), "/")
    val trimmed = if (collapsed.length > 1) collapsed.trimEnd('/') else collapsed
    return if (trimmed == "/") "" else trimmed
}
