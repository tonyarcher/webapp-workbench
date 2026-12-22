package timesupapi.activitypub

import timesupapi.fetch.PinnedResponse
import timesupapi.fetch.PinnedTransport
import timesupapi.fetch.PublicDnsResolver
import timesupapi.fetch.RobotsBlockedException
import timesupapi.fetch.RobotsGate
import timesupapi.fetch.SocketPinnedTransport
import timesupapi.fetch.sendPinned
import timesupapi.platform.FETCH_TIMEOUT_MS
import timesupapi.platform.MAX_FEED_BYTES
import java.io.IOException
import java.net.URI

/** Fetched JSON document: status, body, validators, and post-redirect URL. */
data class FetchedJson(
    val status: Int,
    val bodyText: String?,
    val etag: String?,
    val lastModified: String?,
    val finalUrl: String?,
)

/** Sealed fetch surface for ActivityPub JSON: SSRF safety comes from the pinned sender. */
interface ActivityPubFetcher {
    fun getJson(url: String, etag: String? = null, lastModified: String? = null): FetchedJson
}

private const val MAX_FETCH_HOPS = 6
private const val MAX_REDIRECTS = 5
private const val NOT_MODIFIED = 304
private const val HTTP_OK = 200

/** Pinned-DNS JSON fetcher with ActivityPub content negotiation. No body is ever logged. */
internal class PinnedActivityPubFetcher(
    allowLocal: Boolean,
    private val robots: RobotsGate? = null,
    private val transport: PinnedTransport = SocketPinnedTransport,
) : ActivityPubFetcher {
    private val resolver = PublicDnsResolver(allowLocal)

    override fun getJson(url: String, etag: String?, lastModified: String?): FetchedJson {
        var current = url
        repeat(MAX_FETCH_HOPS) { hop ->
            if (robots?.beforeRequest(current) == false) throw RobotsBlockedException()
            val resp = send(current, apHeaders(etag, lastModified))
            val loc = resp.headers["location"]?.firstOrNull()
            if (resp.status in 300..399 && loc != null) {
                current = redirectTarget(current, loc, hop)
                return@repeat
            }
            return toResult(resp, current)
        }
        throw IllegalStateException("Too many redirects")
    }

    private fun redirectTarget(current: String, location: String, hop: Int): String {
        if (hop >= MAX_REDIRECTS) throw IllegalStateException("Too many redirects")
        return runCatching { URI(current).resolve(location).toString() }
            .getOrElse { throw IllegalStateException("Bad redirect") }
    }

    private fun send(url: String, headers: Map<String, String>): PinnedResponse = try {
        transport.get(url, resolver, FETCH_TIMEOUT_MS, headers, MAX_FEED_BYTES)
    } catch (err: IllegalArgumentException) {
        throw err
    } catch (err: IOException) {
        throw wrapFetch(err)
    }

    private fun toResult(resp: PinnedResponse, finalUrl: String): FetchedJson {
        val etag = resp.headers["etag"]?.firstOrNull()
        val lastMod = resp.headers["last-modified"]?.firstOrNull()
        if (resp.status == NOT_MODIFIED) return FetchedJson(NOT_MODIFIED, null, etag, lastMod, finalUrl)
        if (resp.status !in 200..299) throw IllegalStateException("HTTP ${resp.status}")
        return FetchedJson(HTTP_OK, String(resp.body, Charsets.UTF_8), etag, lastMod, finalUrl)
    }

    private fun wrapFetch(err: IOException): IllegalStateException {
        if (err is timesupapi.fetch.BodyTooLargeException) return IllegalStateException("response too large", err)
        val msg = if (err.message?.contains("timed out", ignoreCase = true) == true) {
            "Request timed out"
        } else {
            err.message
        }
        return IllegalStateException(msg ?: "fetch failed", err)
    }
}

private fun apHeaders(etag: String?, lastModified: String?): Map<String, String> = buildMap {
    put("User-Agent", "times-up-server/0.1")
    // jrd+json included: Mastodon's WebFinger guards responses on it.
    put(
        "Accept",
        "application/activity+json, application/jrd+json;q=0.9, application/ld+json;q=0.9, application/json;q=0.8",
    )
    etag?.let { put("If-None-Match", it) }
    lastModified?.let { put("If-Modified-Since", it) }
}
