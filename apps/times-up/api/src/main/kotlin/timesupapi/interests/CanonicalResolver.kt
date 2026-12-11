package timesupapi.interests

import timesupapi.fetch.PinnedTransport
import timesupapi.fetch.PublicDnsResolver
import timesupapi.fetch.SocketPinnedTransport
import java.net.URI

private const val MAX_REDIRECTS = 5
private const val TIMEOUT_MS = 10_000L

// Canonical checks never read the body; the cap only bounds the discard.
private const val MAX_BYTES = 65_536
private const val USER_AGENT = "times-up-server/0.1"

private val REDIRECT_STATUSES = setOf(301, 302, 303, 307, 308)

/**
 * R12 canonical-link resolution through the pinned safe-fetch seam:
 * every hop (including each redirect) is re-validated and DNS-pinned by
 * the transport. Bounded hops; any failure returns null so callers keep
 * the original URL. GET stands in for HEAD (the seam has no HEAD) and
 * the body is discarded under a small cap.
 */
class CanonicalResolver(private val transport: PinnedTransport = SocketPinnedTransport, allowLocal: Boolean = false) {
    private val resolver = PublicDnsResolver(allowLocal)

    fun resolve(rawUrl: String): String? {
        var current = rawUrl
        repeat(MAX_REDIRECTS + 1) {
            val response = try {
                transport.get(current, resolver, TIMEOUT_MS, mapOf("User-Agent" to USER_AGENT), MAX_BYTES)
            } catch (_: Exception) {
                return null
            }
            if (response.status in 200..299) return normalize(current)
            if (response.status !in REDIRECT_STATUSES) return null
            val location = response.headers.entries
                .firstOrNull { it.key.equals("Location", ignoreCase = true) }
                ?.value?.firstOrNull() ?: return null
            current = try {
                URI(current).resolve(location).toString()
            } catch (_: Exception) {
                return null
            }
        }
        return null
    }

    /** Internal for branch tests; production callers go through resolve(). */
    internal fun normalize(url: String): String? = try {
        val parsed = URI(url)
        val host = parsed.host?.lowercase()?.removePrefix("www.") ?: return null
        val path = parsed.path?.trimEnd('/') ?: ""
        "https://$host$path"
    } catch (_: Exception) {
        null
    }
}
