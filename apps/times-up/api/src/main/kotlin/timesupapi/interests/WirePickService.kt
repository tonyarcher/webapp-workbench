package timesupapi.interests

import org.springframework.stereotype.Service
import timesupapi.feeds.parseFeedXml
import timesupapi.fetch.FeedFetcher
import timesupapi.platform.safeHttpUrl
import java.net.URLEncoder
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.UUID

data class WirePick(
    val id: String,
    val title: String,
    val url: String,
    val source: String,
    val interest: String,
    val publishedAt: Long,
)

private data class WireCache(val builtAt: Instant, val picks: List<WirePick>)

/**
 * Free outside-subscription news wire. Google News RSS search is used only as
 * a discovery feed; no Google News subscription or article ingestion is
 * created. Results are cited links assembled from feed metadata.
 */
@Service
class WirePickService(
    private val interests: InterestRepo,
    private val feeds: FeedFetcher,
    private val flags: InterestFlagsService,
) {
    internal var clock: Clock = Clock.systemUTC()
    private val cache = mutableMapOf<UUID, WireCache>()

    @Synchronized
    fun picks(userId: UUID, limit: Int = 12): List<WirePick> {
        if (!flags.flags().sensorsEnabled) return emptyList()
        val now = clock.instant()
        cache[userId]?.takeIf { now.isBefore(it.builtAt.plus(CACHE_TTL)) }?.let { return it.picks.take(limit) }
        val rows = interests.findByUserIdAndEnabled(userId, true)
            .filter { it.kind != InterestKind.SOURCE.name }
            .sortedByDescending { it.weight }
            .take(MAX_INTERESTS)
        val picks = rows.flatMap { row -> search(row.label) }
            .distinctBy { it.url }
            .take(limit.coerceAtLeast(0))
        cache[userId] = WireCache(now, picks)
        return picks
    }

    private fun search(label: String): List<WirePick> = try {
        val query = URLEncoder.encode("\"" + label + "\"", Charsets.UTF_8)
        val url = GOOGLE_NEWS_RSS + "?q=" + query + "+when:1d&hl=en-US&gl=US&ceid=US:en"
        val result = feeds.fetch(url)
        val parsed = result.text?.let { parseFeedXml(it, 0L) } ?: return emptyList()
        parsed.items.mapNotNull { item ->
            val link = safeHttpUrl(item.link) ?: return@mapNotNull null
            val split = item.title.lastIndexOf(" - ")
            val title = if (split > 0) item.title.substring(0, split) else item.title
            val source = if (split > 0) item.title.substring(split + 3) else "Google News"
            WirePick(link, title.ifBlank { source }, link, source, label, item.published)
        }
    } catch (_: Exception) {
        emptyList()
    }

    private companion object {
        const val GOOGLE_NEWS_RSS = "https://news.google.com/rss/search"
        const val MAX_INTERESTS = 3
        val CACHE_TTL: Duration = Duration.ofMinutes(30)
    }
}
