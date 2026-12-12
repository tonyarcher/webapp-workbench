package timesupapi.reddit

import timesupapi.fetch.PinnedTransport
import timesupapi.fetch.PublicDnsResolver
import timesupapi.fetch.SocketPinnedTransport
import timesupapi.platform.FETCH_TIMEOUT_MS
import timesupapi.platform.MAX_FEED_BYTES
import java.io.IOException

const val REDDIT_NOT_CONFIGURED = "Reddit API credentials not configured"
internal const val REDDIT_DEFAULT_USER_AGENT = "webapp-workbench:times-up:1.0"
private const val TOKEN_URL = "https://www.reddit.com/api/v1/access_token"
private const val TOKEN_MAX_BYTES = 4096
private const val TOKEN_REFRESH_MARGIN_MS = 60_000L
private const val MILLIS_PER_SECOND = 1000L

/** Public Reddit JSON read surface; app-only OAuth, no user login or stored passwords. */
interface RedditClient {
    fun getJson(url: String): String
}

/**
 * App-only OAuth client: exchanges the server's Reddit app credentials
 * (REDDIT_CLIENT_ID/SECRET env, never user credentials) for a bearer token,
 * caches it until near expiry, and retries a 401 once with a fresh token.
 * Without configured credentials every call fails fast with
 * [REDDIT_NOT_CONFIGURED] and ingest records that as the feed error.
 */
class PinnedRedditClient(
    allowLocal: Boolean,
    private val transport: PinnedTransport = SocketPinnedTransport,
    private val clientId: String? = null,
    private val clientSecret: String? = null,
    private val userAgent: String = DEFAULT_USER_AGENT,
    private val nowMs: () -> Long = System::currentTimeMillis,
) : RedditClient {
    private val resolver = PublicDnsResolver(allowLocal)

    @Volatile private var cachedToken: String? = null

    @Volatile private var expiresAtMs: Long = 0L

    val configured: Boolean get() = !clientId.isNullOrBlank() && !clientSecret.isNullOrBlank()

    override fun getJson(url: String): String {
        val token = token() ?: throw IllegalStateException(REDDIT_NOT_CONFIGURED)
        return try {
            fetch(url, token)
        } catch (err: IllegalStateException) {
            if (err.message != "HTTP 401") throw err
            fetch(url, freshToken())
        }
    }

    private fun fetch(url: String, token: String): String {
        val resp = sendAuthed(url, token)
        if (resp.status !in 200..299) badStatus(resp.status)
        return resp.body.toString(Charsets.UTF_8)
    }

    private fun sendAuthed(url: String, token: String): timesupapi.fetch.PinnedResponse = try {
        transport.get(url, resolver, FETCH_TIMEOUT_MS, headers(token), MAX_FEED_BYTES)
    } catch (err: IllegalArgumentException) {
        throw err
    } catch (err: IOException) {
        throw wrapFetch(err)
    }

    private fun badStatus(status: Int): Nothing = throw IllegalStateException("HTTP $status")

    private fun headers(token: String): Map<String, String> = mapOf(
        "User-Agent" to userAgent,
        "Accept" to "application/json",
        "Authorization" to "Bearer $token",
    )

    private fun token(): String? {
        if (!configured) return null
        val cached = cachedToken
        if (cached != null && nowMs() < expiresAtMs - TOKEN_REFRESH_MARGIN_MS) return cached
        return freshToken()
    }

    private fun freshToken(): String {
        val basic = java.util.Base64.getEncoder().encodeToString("$clientId:$clientSecret".toByteArray())
        val resp = try {
            transport.post(
                TOKEN_URL,
                resolver,
                FETCH_TIMEOUT_MS,
                mapOf(
                    "User-Agent" to userAgent,
                    "Authorization" to "Basic $basic",
                    "Content-Type" to "application/x-www-form-urlencoded",
                ),
                "grant_type=client_credentials".toByteArray(Charsets.UTF_8),
                TOKEN_MAX_BYTES,
            )
        } catch (err: IOException) {
            throw wrapFetch(err)
        }
        if (resp.status !in 200..299) badStatus(resp.status)
        val parsed = parseToken(resp.body.toString(Charsets.UTF_8)) ?: badTokenResponse()
        cachedToken = parsed.first
        expiresAtMs = nowMs() + parsed.second * MILLIS_PER_SECOND
        return parsed.first
    }

    private fun badTokenResponse(): Nothing = throw IllegalStateException("bad token response")

    private fun parseToken(body: String): Pair<String, Long>? {
        val root =
            runCatching { com.fasterxml.jackson.databind.ObjectMapper().readTree(body) }.getOrNull() ?: return null
        val token =
            root.path("access_token").takeIf { it.isTextual }?.asText()?.takeIf { it.isNotBlank() } ?: return null
        val expires = root.path("expires_in").takeIf { it.isNumber }?.asLong() ?: DEFAULT_TOKEN_SECONDS
        return token to expires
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
        const val DEFAULT_TOKEN_SECONDS = 3600L
        const val DEFAULT_USER_AGENT = REDDIT_DEFAULT_USER_AGENT
    }
}
