package siloapi.feeds

import java.net.URI

internal fun canonicalFeedUrl(raw: String): String {
    val trimmed = raw.trim()
    val uri = runCatching { URI(trimmed) }.getOrNull() ?: return trimmed
    val scheme = uri.scheme?.lowercase() ?: return trimmed
    val host = uri.host?.lowercase() ?: return trimmed
    if (scheme != "http" && scheme != "https") return trimmed
    val port = when {
        uri.port < 0 -> -1
        scheme == "http" && uri.port == 80 -> -1
        scheme == "https" && uri.port == 443 -> -1
        else -> uri.port
    }
    val path = normalizePath(uri.rawPath)
    val query = uri.rawQuery?.let { "?$it" } ?: ""
    return runCatching { URI(scheme, uri.rawUserInfo, host, port, path, null, null).toString() + query }
        .getOrDefault(trimmed)
}

private fun normalizePath(rawPath: String?): String {
    val value = rawPath?.takeIf { it.isNotEmpty() } ?: ""
    val collapsed = value.replace(Regex("/+"), "/")
    val trimmed = if (collapsed.length > 1) collapsed.trimEnd('/') else collapsed
    return if (trimmed == "/") "" else trimmed
}
