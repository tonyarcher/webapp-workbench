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
private const val TOO_MANY_REQUESTS = 429
private const val SERVICE_UNAVAILABLE = 503
private const val MILLIS_PER_SECOND = 1000L
private const val MAX_RETRY_AFTER_SECONDS = 604_800L

class HttpFeedFetcher(
    private val allowLocal: Boolean,
    private val robots: RobotsGate? = null,
    private val transport: PinnedTransport = SocketPinnedTransport,
    private val nowMs: () -> Long = System::currentTimeMillis,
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
        if (resp.status == TOO_MANY_REQUESTS || resp.status == SERVICE_UNAVAILABLE) {
            return retryAfterResult(resp, etag, lastMod, finalUrl, movedPermanently)
        }
        if (resp.status !in 200..299) throw IllegalStateException("HTTP ${resp.status}")
        return FetchResult(HTTP_OK, String(resp.body, Charsets.UTF_8), etag, lastMod, finalUrl, movedPermanently)
    }

    private fun retryAfterResult(
        resp: PinnedResponse,
        etag: String?,
        lastMod: String?,
        finalUrl: String,
        movedPermanently: Boolean,
    ): FetchResult = FetchResult(
        resp.status,
        etag = etag,
        lastModified = lastMod,
        finalUrl = finalUrl,
        movedPermanently = movedPermanently,
        retryAfterSeconds = parseRetryAfter(resp.headers["retry-after"]?.firstOrNull()),
    )

    /** Retry-After as delta-seconds or HTTP-date, clamped to [0, MAX_RETRY_AFTER_SECONDS]. */
    private fun parseRetryAfter(raw: String?): Long? {
        val value = raw?.trim().orEmpty()
        if (value.isEmpty()) return null
        value.toLongOrNull()?.let { return it.coerceIn(0L, MAX_RETRY_AFTER_SECONDS) }
        val at = runCatching {
            java.time.OffsetDateTime.parse(value, java.time.format.DateTimeFormatter.RFC_1123_DATE_TIME)
        }.getOrNull() ?: return null
        val seconds = (at.toInstant().toEpochMilli() - nowMs()) / MILLIS_PER_SECOND
        return seconds.coerceIn(0L, MAX_RETRY_AFTER_SECONDS)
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
