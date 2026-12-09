package timesupapi.atprotocol

import timesupapi.fetch.PinnedResponse
import timesupapi.fetch.PinnedTransport
import timesupapi.fetch.PublicDnsResolver
import timesupapi.platform.FETCH_TIMEOUT_MS
import timesupapi.platform.MAX_FEED_BYTES
import java.io.IOException

/** Public XRPC JSON fetch surface: Atprotocol's public API needs no auth. */
interface AtprotocolFetcher {
    fun getJson(url: String): String
}

/** Pinned-DNS JSON fetcher for public.api.bsky.app. No body is ever logged. */
internal class PinnedAtprotocolFetcher(
    allowLocal: Boolean,
    private val transport: PinnedTransport = timesupapi.fetch.SocketPinnedTransport,
) : AtprotocolFetcher {
    private val resolver = PublicDnsResolver(allowLocal)

    override fun getJson(url: String): String {
        var current = url
        repeat(MAX_FETCH_HOPS) { hop ->
            val resp = send(current)
            val loc = resp.headers["location"]?.firstOrNull()
            if (resp.status in 300..399 && loc != null) {
                current = redirectTarget(current, loc, hop)
                return@repeat
            }
            if (resp.status !in 200..299) throw IllegalStateException("HTTP ${resp.status}")
            return resp.body.toString(Charsets.UTF_8)
        }
        throw IllegalStateException("Too many redirects")
    }

    private fun send(url: String): PinnedResponse = try {
        transport.get(url, resolver, FETCH_TIMEOUT_MS, HEADERS, MAX_FEED_BYTES)
    } catch (err: IllegalArgumentException) {
        throw err
    } catch (err: IOException) {
        throw wrapFetch(err)
    }

    private fun redirectTarget(current: String, location: String, hop: Int): String {
        if (hop >= MAX_REDIRECTS) throw IllegalStateException("Too many redirects")
        return runCatching { java.net.URI(current).resolve(location).toString() }
            .getOrElse { throw IllegalStateException("Bad redirect", it) }
    }

    private fun wrapFetch(err: IOException): IllegalStateException {
        val msg = if (err.message?.contains("timed out", ignoreCase = true) == true) {
            "Request timed out"
        } else {
            err.message
        }
        return IllegalStateException(msg ?: "fetch failed", err)
    }

    private companion object {
        const val MAX_FETCH_HOPS = 6
        const val MAX_REDIRECTS = 5
        val HEADERS = mapOf(
            "User-Agent" to "times-up-server/0.1",
            "Accept" to "application/json",
        )
    }
}
