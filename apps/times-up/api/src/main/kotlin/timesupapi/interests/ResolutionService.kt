package timesupapi.interests

import org.springframework.stereotype.Service
import timesupapi.feeds.descendants
import timesupapi.feeds.parseXml
import timesupapi.fetch.FeedFetcher
import timesupapi.platform.domainOf
import timesupapi.platform.safeHttpUrl
import java.net.URLEncoder
import java.text.Normalizer
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.Locale

private const val GOOGLE_NEWS_RSS = "https://news.google.com/rss/search"
private const val RESOLVED_CONFIDENCE = 0.7
private const val TOO_MANY_REQUESTS = 429
private const val SERVER_ERROR_MIN = 500
private const val SERVER_ERROR_MAX = 599
private val RATE_LIMIT_BACKOFF = Duration.ofMinutes(5)
private val SERVER_ERROR_BACKOFF = Duration.ofMinutes(1)
private val EMPTY_RESULT_BACKOFF = Duration.ofHours(6)
private val HTTP_STATUS = Regex("""HTTP (\d+)""")

data class ResolutionOutcome(val host: String?, val confidence: Double, val retryAt: Instant?)

/**
 * Resolves a source label through Google News RSS and keeps a global cache.
 * Network access goes through the pinned/SSRF-safe [FeedFetcher]; XML uses the
 * repo parser with DOCTYPE/external entities disabled. No labels or payloads
 * are logged. Failures are cached with a backoff instead of retrying hot.
 */
@Service
class ResolutionService(private val cache: ResolutionCacheRepo, private val feeds: FeedFetcher) {
    internal var clock: Clock = Clock.systemUTC()

    fun resolve(label: String): ResolutionOutcome {
        val key = normalizeKey(label)
        if (key.isEmpty()) return ResolutionOutcome(null, 0.0, null)
        val cached = cache.findByLabelKey(key)
        if (cached?.host != null) return ResolutionOutcome(cached.host, cached.confidence, null)
        val now = clock.instant()
        if (cached?.nextAttemptAt?.isAfter(now) ==
            true
        ) {
            return ResolutionOutcome(null, cached.confidence, cached.nextAttemptAt)
        }
        return fetchAndCache(key, cached, now)
    }

    private fun fetchAndCache(key: String, cached: ResolutionCacheEntity?, now: Instant): ResolutionOutcome {
        val query = URLEncoder.encode(key, Charsets.UTF_8)
        val url = GOOGLE_NEWS_RSS + "?q=" + query + "&hl=en-US&gl=US&ceid=US:en"
        val host = try {
            val result = feeds.fetch(url)
            result.text?.let(::extractHost)
        } catch (err: IllegalArgumentException) {
            throw err
        } catch (err: IllegalStateException) {
            val status = HTTP_STATUS.find(err.message.orEmpty())?.groupValues?.get(1)?.toIntOrNull()
            save(cached, key, null, 0.0, now.plus(backoffFor(status)))
            return ResolutionOutcome(null, 0.0, now.plus(backoffFor(status)))
        }
        val retryAt = if (host == null) now.plus(EMPTY_RESULT_BACKOFF) else null
        val confidence = if (host == null) 0.0 else RESOLVED_CONFIDENCE
        save(cached, key, host, confidence, retryAt)
        return ResolutionOutcome(host, confidence, retryAt)
    }

    private fun save(row: ResolutionCacheEntity?, key: String, host: String?, confidence: Double, retryAt: Instant?) {
        val target = row ?: ResolutionCacheEntity(labelKey = key)
        target.host = host
        target.method = "google-news-rss"
        target.confidence = confidence
        target.lastCheckedAt = clock.instant()
        target.nextAttemptAt = retryAt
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
