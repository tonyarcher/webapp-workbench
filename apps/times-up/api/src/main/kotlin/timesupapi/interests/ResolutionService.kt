package timesupapi.interests

import org.springframework.stereotype.Service
import timesupapi.feeds.descendants
import timesupapi.feeds.parseXml
import timesupapi.fetch.FeedFetcher
import timesupapi.fetch.FetchResult
import timesupapi.fetch.PageFetcher
import timesupapi.platform.domainOf
import timesupapi.platform.safeHttpUrl
import timesupapi.scrape.FeedDiscoveryService
import java.net.URLEncoder
import java.text.Normalizer
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.Locale

private const val GOOGLE_NEWS_HOST = "news.google.com"
private const val GOOGLE_NEWS_RSS = "https://news.google.com/rss/search"
private const val RESOLVED_CONFIDENCE = 0.7
private const val TOO_MANY_REQUESTS = 429
private const val SERVER_ERROR_MIN = 500
private const val SERVER_ERROR_MAX = 599
private val RATE_LIMIT_BACKOFF = Duration.ofMinutes(5)
private val SERVER_ERROR_BACKOFF = Duration.ofMinutes(1)
private val EMPTY_RESULT_BACKOFF = Duration.ofHours(6)
private val HTTP_STATUS = Regex("""HTTP (\d+)""")

data class ResolutionOutcome(
    val host: String?,
    val confidence: Double,
    val retryAt: Instant?,
    val feedUrls: List<String> = emptyList(),
)

data class ResolutionFeedOutcome(val urls: List<String>, val retryAt: Instant?)

/** Newline-separated URLs stay diffable and avoid a JSON dependency in the cache row. */
internal object ResolutionFeedUrls {
    fun encode(urls: List<String>): String = urls.distinct().joinToString("\n")
    fun decode(value: String?): List<String> = value?.lines()?.filter { it.isNotBlank() }?.distinct().orEmpty()
}

/**
 * Resolves a source label through Google News RSS, then discovers publisher feeds.
 * Every request uses the pinned/SSRF-safe fetch seams and the shared rate limiter.
 * Successful hosts and feed URLs are permanent cache entries; failures back off.
 */
@Service
class ResolutionService(private val cache: ResolutionCacheRepo, private val feeds: FeedFetcher, pages: PageFetcher) {
    internal var clock: Clock = Clock.systemUTC()
    internal var canonical: CanonicalResolver = CanonicalResolver()
    internal var minDelayMs: Long = resolutionEnvLong("SOURCE_RESOLUTION_MIN_DELAY_MS", 200L).coerceAtLeast(0L)
    internal var hourlyLimit: Int = resolutionEnvInt("SOURCE_RESOLUTION_HOURLY_MAX", 600).coerceAtLeast(1)
    internal var sleeper: (Long) -> Unit = Thread::sleep
    internal var limiter = ResolutionRateLimiter(
        { clock.instant() },
        minDelayMs,
        HOST_WINDOW_MS,
        HOST_MAX,
        HOUR_WINDOW_MS,
        hourlyLimit,
    )

    private val gatedFeeds = object : FeedFetcher {
        override fun fetch(url: String, etag: String?, lastModified: String?): FetchResult {
            val target = safeHttpUrl(url) ?: throw IllegalArgumentException("unsafe feed URL")
            awaitRequest(domainOf(target))
            return feeds.fetch(target, etag, lastModified)
        }
    }
    private val gatedPages = object : PageFetcher {
        override fun fetchHtml(url: String): String {
            val target = safeHttpUrl(url) ?: throw IllegalArgumentException("unsafe page URL")
            awaitRequest(domainOf(target))
            return pages.fetchHtml(target)
        }
    }
    internal var discovery = FeedDiscoveryService(gatedPages, gatedFeeds)

    fun resolve(label: String): ResolutionOutcome {
        val key = normalizeKey(label)
        if (key.isEmpty()) return ResolutionOutcome(null, 0.0, null)
        val cached = cache.findByLabelKey(key)
        if (cached?.host != null) return resolveCachedHost(cached)
        val now = clock.instant()
        if (cached?.nextAttemptAt?.isAfter(now) == true) {
            return ResolutionOutcome(null, cached.confidence, cached.nextAttemptAt)
        }
        return fetchAndCache(key, cached, now)
    }

    private fun resolveCachedHost(cached: ResolutionCacheEntity): ResolutionOutcome {
        val urls = ResolutionFeedUrls.decode(cached.feedUrls)
        if (cached.feedUrls != null) return ResolutionOutcome(cached.host, cached.confidence, null, urls)
        if (cached.nextAttemptAt?.isAfter(clock.instant()) == true) {
            return ResolutionOutcome(cached.host, cached.confidence, cached.nextAttemptAt)
        }
        val now = clock.instant()
        val found = discoverFeeds(requireNotNull(cached.host), now)
        save(cached, cached.labelKey, cached.host, cached.confidence, found)
        return ResolutionOutcome(cached.host, cached.confidence, found.retryAt, found.urls)
    }

    private fun fetchAndCache(key: String, cached: ResolutionCacheEntity?, now: Instant): ResolutionOutcome {
        val query = URLEncoder.encode(key, Charsets.UTF_8)
        val url = GOOGLE_NEWS_RSS + "?q=" + query + "&hl=en-US&gl=US&ceid=US:en"
        val host = try {
            awaitRequest(GOOGLE_NEWS_HOST)
            feeds.fetch(url).text?.let(::extractHost)
        } catch (err: IllegalArgumentException) {
            throw err
        } catch (err: IllegalStateException) {
            val status = HTTP_STATUS.find(err.message.orEmpty())?.groupValues?.get(1)?.toIntOrNull()
            val retryAt = now.plus(backoffFor(status))
            save(cached, key, null, 0.0, ResolutionFeedOutcome(emptyList(), retryAt))
            return ResolutionOutcome(null, 0.0, retryAt)
        }
        if (host == null) {
            val retryAt = now.plus(EMPTY_RESULT_BACKOFF)
            save(cached, key, null, 0.0, ResolutionFeedOutcome(emptyList(), retryAt))
            return ResolutionOutcome(null, 0.0, retryAt)
        }
        val found = discoverFeeds(host, now)
        save(cached, key, host, RESOLVED_CONFIDENCE, found)
        return ResolutionOutcome(host, RESOLVED_CONFIDENCE, found.retryAt, found.urls)
    }

    private fun discoverFeeds(host: String, now: Instant): ResolutionFeedOutcome = try {
        // R12: canonicalize discovered feed URLs (redirects resolved via
        // the pinned seam) so cache rows store final links; failures keep
        // the discovered URL.
        val urls = discovery.discover("https://" + host).feeds
            .map { found -> canonical.resolve(found.url) ?: found.url }
            .distinct()
        if (urls.isEmpty()) {
            ResolutionFeedOutcome(emptyList(), now.plus(EMPTY_RESULT_BACKOFF))
        } else {
            ResolutionFeedOutcome(urls, null)
        }
    } catch (err: IllegalArgumentException) {
        throw err
    } catch (_: Exception) {
        ResolutionFeedOutcome(emptyList(), now.plus(SERVER_ERROR_BACKOFF))
    }

    private fun awaitRequest(host: String) {
        while (true) {
            if (Thread.currentThread().isInterrupted) throw IllegalStateException("resolver interrupted")
            val at = clock.instant()
            val delay = limiter.delayMs(host, at)
            if (delay <= 0L && limiter.tryAcquire(host, at)) return
            sleeper(delay.coerceAtLeast(1L))
        }
    }

    private fun save(
        row: ResolutionCacheEntity?,
        key: String,
        host: String?,
        confidence: Double,
        found: ResolutionFeedOutcome,
    ) {
        val target = row ?: ResolutionCacheEntity(labelKey = key)
        target.host = host
        target.method = "google-news-rss"
        target.confidence = confidence
        target.lastCheckedAt = clock.instant()
        target.nextAttemptAt = found.retryAt
        target.feedUrls = found.urls.takeIf { it.isNotEmpty() }?.let(ResolutionFeedUrls::encode)
        cache.save(target)
    }

    private fun extractHost(xml: String): String? = try {
        val hosts = parseXml(xml).documentElement.descendants("source")
            .mapNotNull { source -> source.getAttribute("url").takeIf { it.isNotBlank() } }
            .mapNotNull { url -> domainOf(safeHttpUrl(url)).takeIf { it.isNotEmpty() } }
            .distinct()
        hosts.singleOrNull()
    } catch (_: Exception) {
        null
    }

    private fun backoffFor(status: Int?): Duration = when {
        status == TOO_MANY_REQUESTS -> RATE_LIMIT_BACKOFF
        status != null && status in SERVER_ERROR_MIN..SERVER_ERROR_MAX -> SERVER_ERROR_BACKOFF
        else -> SERVER_ERROR_BACKOFF
    }

    private fun normalizeKey(value: String): String = Normalizer.normalize(value.trim(), Normalizer.Form.NFKC)
        .lowercase(Locale.ROOT)
        .replace("ß", "ss")
        .replace(Regex("\\s+"), " ")
}

private const val HOST_WINDOW_MS = 1_000L
private const val HOST_MAX = 1
private const val HOUR_WINDOW_MS = 3_600_000L

private fun resolutionEnvLong(name: String, default: Long): Long = System.getenv(name)?.toLongOrNull() ?: default

private fun resolutionEnvInt(name: String, default: Int): Int = System.getenv(name)?.toIntOrNull() ?: default
