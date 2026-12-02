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

/** Fetches and parses a feed without subscribing, so the user can judge quality. */
@Service
class FeedPreviewService(private val fetcher: FeedFetcher) {
    fun preview(url: String?): FeedPreviewJson {
        val raw = url?.trim().orEmpty()
        val validated = safeHttpUrl(raw)
            ?: throw ApiException(HttpStatus.BAD_REQUEST, "Invalid feed URL (must be http/https)")
        val result = try {
            fetcher.fetch(validated)
        } catch (_: Exception) {
            throw ApiException(HttpStatus.BAD_REQUEST, "Could not fetch feed")
        }
        if (result.status !in 200..299) throw ApiException(HttpStatus.BAD_REQUEST, "Could not fetch feed")
        val xml = result.text?.takeIf { it.isNotBlank() }
            ?: throw ApiException(HttpStatus.BAD_REQUEST, "Feed response was empty")
        val parsed = try {
            parseFeedXml(xml, System.currentTimeMillis())
        } catch (_: Exception) {
            throw ApiException(HttpStatus.BAD_REQUEST, "Not a valid feed")
        }
        val items = parsed.items.sortedByDescending { it.published }
        val recent = items.take(5).map { FeedPreviewItem(it.title, it.published, it.link) }
        return FeedPreviewJson(
            url = validated,
            title = parsed.title.ifBlank { validated },
            siteUrl = parsed.siteUrl,
            itemCount = items.size,
            recentItems = recent,
            lastPublishedAt = items.firstOrNull()?.published,
            averageIntervalHours = averageIntervalHours(items.map { it.published }),
        )
    }

    private fun averageIntervalHours(published: List<Long>): Int? {
        val sorted = published.filter { it > 0 }.sortedDescending()
        if (sorted.size < 2) return null
        val gaps = sorted.zipWithNext { a, b -> a - b }.filter { it > 0 }
        if (gaps.isEmpty()) return null
        val avgMs = gaps.average()
        return (avgMs / 3_600_000.0).toInt().coerceAtLeast(0)
    }
}
