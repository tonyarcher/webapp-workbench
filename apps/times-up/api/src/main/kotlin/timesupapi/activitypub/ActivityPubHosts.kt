package timesupapi.activitypub

import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException

private val LOCAL_TLDS = setOf("local", "localhost", "invalid", "test", "example", "internal")
private const val MIN_TLD_CHARS = 2
private const val MIN_LABELS = 2
private const val MAX_LABEL_CHARS = 63
private const val MAX_HOST_CHARS = 253

private fun isHostLabel(label: String): Boolean =
    label.length in 1..MAX_LABEL_CHARS && label.first().isAsciiAlnum() && label.last().isAsciiAlnum() &&
        label.all { it.isAsciiAlnum() || it == '-' }

private fun Char.isAsciiAlnum(): Boolean = this in 'a'..'z' || this in '0'..'9'

private fun isPublicHostShape(host: String, labels: List<String>): Boolean =
    host.isNotEmpty() && host.length <= MAX_HOST_CHARS && labels.size >= MIN_LABELS && labels.all(::isHostLabel)

private fun isIpOrLocalHost(host: String, labels: List<String>): Boolean =
    labels.all { label -> label.all { c -> c.isDigit() } } || host.contains(':') ||
        host == "localhost" || host.endsWith(".localhost")

private fun isPublicTld(host: String): Boolean {
    val tld = host.substringAfterLast('.')
    return tld.length >= MIN_TLD_CHARS && tld.all { it in 'a'..'z' } && tld !in LOCAL_TLDS
}

/** Lowercases the host, or throws 400 for anything that is not a public DNS name. */
internal fun validateInstance(raw: String?): String {
    val host = raw?.trim()?.lowercase().orEmpty()
    val labels = host.split('.')
    if (!isPublicHostShape(host, labels) || isIpOrLocalHost(host, labels) || !isPublicTld(host)) {
        throw ApiException(HttpStatus.BAD_REQUEST, "Instance must be a public server")
    }
    return host
}
