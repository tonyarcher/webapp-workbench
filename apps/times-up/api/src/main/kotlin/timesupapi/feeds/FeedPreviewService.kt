package timesupapi.feeds

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.fetch.FeedFetcher
import timesupapi.platform.ApiException
import timesupapi.platform.safeHttpUrl

data class FeedPreviewItem(val title: String, val publishedAt: Long? = null, val link: String? = null)

data class FeedPreviewJson(
    val url: String,
    val title: String,
    val siteUrl: String? = null,
    val itemCount: Int,
    val recentItems: List<FeedPreviewItem>,
    val lastPublishedAt: Long? = null,
    val averageIntervalHours: Int? = null,
)

data class FeedPreviewBody(val url: String? = null)

private const val MS_PER_HOUR = 3_600_000.0
private const val PREVIEW_RECENT_COUNT = 5

/** Fetches and parses a feed without subscribing, so the user can judge quality. */
@Service
class FeedPreviewService(private val fetcher: FeedFetcher) {
    fun preview(url: String?): FeedPreviewJson {
        val validated = safeHttpUrl(url?.trim().orEmpty())
            ?: throw ApiException(HttpStatus.BAD_REQUEST, "Invalid feed URL (must be http/https)")
        val parsed = fetchParsed(validated)
        val items = parsed.items.sortedByDescending { it.published }
        return FeedPreviewJson(
            url = validated,
            title = parsed.title.ifBlank { validated },
            siteUrl = parsed.siteUrl,
            itemCount = items.size,
            recentItems = items.take(PREVIEW_RECENT_COUNT).map { FeedPreviewItem(it.title, it.published, it.link) },
            lastPublishedAt = items.firstOrNull()?.published,
            averageIntervalHours = averageIntervalHours(items.map { it.published }),
        )
    }

    private fun fetchParsed(validated: String): ParsedFeed {
        val result = try {
            fetcher.fetch(validated, null, null)
        } catch (_: Exception) {
            badRequest("Could not fetch feed")
        }
        if (result.status !in 200..299) badRequest("Could not fetch feed")
        val xml = result.text?.takeIf { it.isNotBlank() } ?: badRequest("Feed response was empty")
        return try {
            parseFeedXml(xml, System.currentTimeMillis())
        } catch (_: Exception) {
            badRequest("Not a valid feed")
        }
    }

    private fun badRequest(msg: String): Nothing = throw ApiException(HttpStatus.BAD_REQUEST, msg)

    private fun averageIntervalHours(published: List<Long>): Int? {
        val sorted = published.filter { it > 0 }.sortedDescending()
        if (sorted.size < 2) return null
        val gaps = sorted.zipWithNext { a, b -> a - b }.filter { it > 0 }
        if (gaps.isEmpty()) return null
        return (gaps.average() / MS_PER_HOUR).toInt().coerceAtLeast(0)
    }
}
