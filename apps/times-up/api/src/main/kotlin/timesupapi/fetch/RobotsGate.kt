package timesupapi.fetch

import timesupapi.platform.FETCH_TIMEOUT_MS
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.Locale

private const val CACHE_TTL_MINUTES = 60L
private const val MAX_CRAWL_SLEEP_MS = 10_000L
private const val MAX_ROBOTS_BYTES = 100_000
private const val CLIENT_ERROR_MIN = 400
private const val CLIENT_ERROR_MAX = 499
private const val HTTP_OK = 200

data class RobotsResponse(val status: Int, val text: String?)

interface RobotsFetcher {
    fun fetch(origin: String): RobotsResponse
}

private data class CachedPolicy(val policy: RobotsPolicy, val expiresAt: Instant)

/** Conservative robots.txt gate with a bounded cache and per-origin crawl delay. */
class RobotsGate(
    private val fetcher: RobotsFetcher,
    private val clock: Clock = Clock.systemUTC(),
    private val sleeper: (Long) -> Unit = Thread::sleep,
    private val maxSleepMs: Long = MAX_CRAWL_SLEEP_MS,
) {
    private val cache = mutableMapOf<String, CachedPolicy>()
    private val lastRequest = mutableMapOf<String, Instant>()

    @Synchronized
    fun beforeRequest(url: String): Boolean {
        if (isYouTubeFeedUrl(url)) return true
        val origin = originOf(url) ?: return false
        val policy = policy(origin)
        if (!policy.allows(pathOf(url))) return false
        val now = clock.instant()
        val remaining =
            lastRequest[origin]?.let { policy.crawlDelayMs - (now.toEpochMilli() - it.toEpochMilli()) } ?: 0L
        // Publisher crawl delays are unbounded; cap the nap so one slow origin
        // cannot pin a request thread for minutes.
        if (remaining > 0L) sleeper(minOf(remaining, maxSleepMs))
        lastRequest[origin] = clock.instant()
        return true
    }

    /**
     * YouTube's videos.xml is its public subscription endpoint, yet robots.txt
     * disallows /feeds/videos.xml for every crawler agent. Subscription feeds
     * are the intended machine-readable channel, so this one path is exempt;
     * every other YouTube path remains gated.
     */
    private fun isYouTubeFeedUrl(url: String): Boolean {
        val uri = runCatching { java.net.URI(url) }.getOrNull() ?: return false
        return uri.host.equals("www.youtube.com", ignoreCase = true) &&
            uri.path?.startsWith("/feeds/videos.xml") == true
    }

    private fun policy(origin: String): RobotsPolicy {
        val now = clock.instant()
        cache[origin]?.takeIf { now.isBefore(it.expiresAt) }?.let { return it.policy }
        val policy = fetchPolicy(origin)
        cache[origin] = CachedPolicy(policy, now.plus(Duration.ofMinutes(CACHE_TTL_MINUTES)))
        return policy
    }

    private fun fetchPolicy(origin: String): RobotsPolicy = try {
        val response = fetcher.fetch(origin)
        when {
            response.status == HTTP_OK -> RobotsPolicyParser.parse(response.text.orEmpty())
            response.status in CLIENT_ERROR_MIN..CLIENT_ERROR_MAX -> RobotsPolicy(emptyList(), 0L)
            else -> RobotsPolicy(listOf(RobotsRule("/", false)), 0L)
        }
    } catch (_: Exception) {
        RobotsPolicy(listOf(RobotsRule("/", false)), 0L)
    }

    private fun originOf(url: String): String? = runCatching {
        val uri = java.net.URI(url)
        val host = uri.host ?: return null
        val port = if (uri.port >= 0) ":" + uri.port else ""
        uri.scheme.lowercase(Locale.ROOT) + "://" + host + port
    }.getOrNull()

    private fun pathOf(url: String): String = runCatching {
        val uri = java.net.URI(url)
        (uri.rawPath?.takeIf { it.isNotEmpty() } ?: "/") + (uri.rawQuery?.let { "?" + it } ?: "")
    }.getOrDefault("/")
}

/** SSRF-safe robots.txt loader used by the production HTTP fetchers. */
class HttpRobotsFetcher(
    private val allowLocal: Boolean,
    private val transport: PinnedTransport = SocketPinnedTransport,
) : RobotsFetcher {
    private val resolver = PublicDnsResolver(allowLocal)

    override fun fetch(origin: String): RobotsResponse {
        val response = transport.get(
            origin.trimEnd('/') + "/robots.txt",
            resolver,
            FETCH_TIMEOUT_MS,
            mapOf("User-Agent" to "TimesUp/1.0", "Accept" to "text/plain,*/*"),
            MAX_ROBOTS_BYTES,
        )
        return RobotsResponse(response.status, String(response.body, Charsets.UTF_8))
    }
}
