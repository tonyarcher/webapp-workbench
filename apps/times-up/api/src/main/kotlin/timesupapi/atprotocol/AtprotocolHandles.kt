package timesupapi.atprotocol

import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException

/** A parsed Bluesky target: a handle to resolve, or a DID to fetch directly. */
internal data class AtprotocolActorRef(val did: String, val handle: String)

internal sealed interface AtprotocolTarget {
    data class Handle(val name: String) : AtprotocolTarget
    data class Did(val did: String) : AtprotocolTarget
}

private const val MIN_TLD_CHARS = 2
private const val MIN_LABELS = 2
private const val MAX_LABEL_CHARS = 63
private const val MAX_HOST_CHARS = 253
private const val AT_PREFIX = "at://"

/** Parses "@alice.bsky.social", a bare handle, a DID, or a bsky.app profile URL. */
internal fun parseAtprotocolInput(raw: String?): AtprotocolTarget {
    val input = raw?.trim().orEmpty()
    if (input.isEmpty()) throw ApiException(HttpStatus.BAD_REQUEST, "Enter a Bluesky handle like @alice.bsky.social")
    if (input.startsWith(AT_PREFIX)) return AtprotocolTarget.Did(validateDid(input.removePrefix(AT_PREFIX)))
    if (input.startsWith("did:")) return AtprotocolTarget.Did(validateDid(input))
    if (input.startsWith("http://", ignoreCase = true) || input.startsWith("https://", ignoreCase = true)) {
        return AtprotocolTarget.Handle(handleFromProfileUrl(input))
    }
    return AtprotocolTarget.Handle(validateHandle(input.removePrefix("@")))
}

private fun handleFromProfileUrl(url: String): String {
    val marker = "bsky.app/profile/"
    val idx = url.indexOf(marker)
    if (idx < 0) throw ApiException(HttpStatus.BAD_REQUEST, "Not a Bluesky profile URL")
    val rest = url.substring(idx + marker.length).substringBefore('/').substringBefore('?')
    return validateHandle(rest)
}

internal fun validateDid(raw: String): String {
    val did = raw.trim()
    if (!did.startsWith("did:plc:") && !did.startsWith("did:web:")) {
        throw ApiException(HttpStatus.BAD_REQUEST, "Unsupported DID (want did:plc: or did:web:)")
    }
    if (did.length <= "did:plc:".length) throw ApiException(HttpStatus.BAD_REQUEST, "Invalid DID")
    return did
}

/** AT handles are domain names: labels of letters/digits/hyphens, TLD of 2+ letters. */
internal fun validateHandle(raw: String): String {
    val handle = raw.trim().lowercase()
    val labels = handle.split('.')
    if (!isValidHandleShape(handle, labels)) {
        throw ApiException(HttpStatus.BAD_REQUEST, "Invalid Bluesky handle")
    }
    return handle
}

private fun isValidHandleShape(handle: String, labels: List<String>): Boolean =
    handle.isNotEmpty() && handle.length <= MAX_HOST_CHARS && labels.size >= MIN_LABELS &&
        labels.all(::isHandleLabel) && isHandleTld(labels.last())

private fun isHandleLabel(label: String): Boolean =
    label.length in 1..MAX_LABEL_CHARS && label.first().isAsciiAlnum() && label.last().isAsciiAlnum() &&
        label.all { it.isAsciiAlnum() || it == '-' }

private fun isHandleTld(tld: String): Boolean = tld.length >= MIN_TLD_CHARS && tld.all { it in 'a'..'z' }

private fun Char.isAsciiAlnum(): Boolean = this in 'a'..'z' || this in '0'..'9'

/** Canonical at:// URI for a DID, the feed row's unique URL. */
internal fun didUri(did: String): String = AT_PREFIX + did

/** DID portion of a stored at:// feed URL. */
internal fun didOf(uri: String): String = uri.removePrefix(AT_PREFIX)
