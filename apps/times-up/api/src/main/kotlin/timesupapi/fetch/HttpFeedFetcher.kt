package timesupapi.fetch

import timesupapi.platform.FETCH_TIMEOUT_MS
import timesupapi.platform.MAX_FEED_BYTES
import java.io.IOException
import java.net.URI

/** Redirect chasing is bounded; 304/200 are HTTP semantics, not tunables. */
private const val MAX_FETCH_HOPS = 6
private const val MAX_REDIRECTS = 5
private const val NOT_MODIFIED = 304
private const val HTTP_OK = 200
private const val HTTP_MOVED_PERMANENTLY = 301
private const val HTTP_PERMANENT_REDIRECT = 308

class HttpFeedFetcher(
    private val allowLocal: Boolean,
    private val robots: RobotsGate? = null,
    private val transport: PinnedTransport = SocketPinnedTransport,
) : FeedFetcher {
    private val resolver = PublicDnsResolver(allowLocal)

    override fun fetch(url: String, etag: String?, lastModified: String?): FetchResult {
        var current = url
        var movedPermanently = false
        repeat(MAX_FETCH_HOPS) { hop ->
            ensureAllowed(current)
            val resp = send(current, fetchHeaders(etag, lastModified))
            val loc = resp.headers["location"]?.firstOrNull()
            if (resp.status in 300..399 && loc != null) {
                if (hop >= MAX_REDIRECTS) throw IllegalStateException("Too many redirects")
                movedPermanently = resp.status == HTTP_MOVED_PERMANENTLY || resp.status == HTTP_PERMANENT_REDIRECT
                current = URI(current).resolve(loc).toString()
                return@repeat
            }
            return toResult(resp, current, movedPermanently)
        }
        throw IllegalStateException("Too many redirects")
    }

    private fun fetchHeaders(etag: String?, lastModified: String?): Map<String, String> = buildMap {
        put("User-Agent", "times-up-server/0.1")
        put(
            "Accept",
            "application/rss+xml, application/atom+xml, application/feed+json, application/json, application/xml, text/xml, */*",
        )
        etag?.let { put("If-None-Match", it) }
        lastModified?.let { put("If-Modified-Since", it) }
    }

    private fun ensureAllowed(url: String) {
        if (robots?.beforeRequest(url) == false) throw IllegalStateException("blocked by robots.txt")
    }

    private fun send(url: String, headers: Map<String, String>): PinnedResponse = try {
        transport.get(url, resolver, FETCH_TIMEOUT_MS, headers, MAX_FEED_BYTES)
    } catch (err: IllegalArgumentException) {
        throw err
    } catch (err: IOException) {
        throw wrapFetch(err)
    }

    private fun toResult(resp: PinnedResponse, finalUrl: String, movedPermanently: Boolean): FetchResult {
        val etag = resp.headers["etag"]?.firstOrNull()
        val lastMod = resp.headers["last-modified"]?.firstOrNull()
        if (resp.status ==
            NOT_MODIFIED
        ) {
            return FetchResult(
                NOT_MODIFIED,
                etag = etag,
                lastModified = lastMod,
                finalUrl = finalUrl,
                movedPermanently = movedPermanently,
            )
        }
        if (resp.status !in 200..299) throw IllegalStateException("HTTP ${resp.status}")
        return FetchResult(HTTP_OK, String(resp.body, Charsets.UTF_8), etag, lastMod, finalUrl, movedPermanently)
    }

    private fun wrapFetch(err: IOException): IllegalStateException {
        if (err is BodyTooLargeException) return IllegalStateException("feed too large", err)
        val msg = if (err.message?.contains("timed out", ignoreCase = true) ==
            true
        ) {
            "Request timed out"
        } else {
            err.message
        }
        return IllegalStateException(msg ?: "fetch failed", err)
    }
}
