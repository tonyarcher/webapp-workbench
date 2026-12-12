package timesupapi.scrape
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.feeds.parseFeedXml
import timesupapi.fetch.FeedFetcher
import timesupapi.fetch.PageFetcher
import timesupapi.platform.ApiException
import timesupapi.scrape.ScrapeFetch
import java.net.URI
private const val MAX_PREVIEWS = 3
private const val MAX_TITLES = 3
private const val NO_FEEDS_STATUS = 422
private const val MAX_PATH_PROBES = 8
private const val PATH_CONFIDENCE = 0.5f
private val COMMON_FEED_PATHS = listOf(
    "/feed",
    "/rss",
    "/rss.xml",
    "/feed.xml",
    "/index.xml",
    "/atom.xml",
    "/rss/",
    "/news/rss.xml",
)

data class DiscoveredFeed(
    val url: String,
    val title: String,
    val type: String,
    val source: String,
    val confidence: Float,
    val recentTitles: List<String> = emptyList(),
    val lastPublished: Long? = null,
)

data class DiscoveryResult(val baseUrl: String, val siteTitle: String?, val feeds: List<DiscoveredFeed>)

/** Fetches a site once, finds its feeds, then peeks at the strongest few. */
@Service
class FeedDiscoveryService(private val pages: PageFetcher, private val feeds: FeedFetcher) {
    fun discover(url: String?): DiscoveryResult {
        val target = ScrapeFetch.target(url)
        val doc = try {
            ScrapeFetch.doc(pages, target)
        } catch (err: ApiException) {
            val feeds = probeCommonFeeds(target)
            if (feeds.isNotEmpty()) return DiscoveryResult(target, null, feeds.take(MAX_PREVIEWS))
            throw err
        }
        val found = FeedDiscovery.candidates(doc, target)
        val feeds = if (found.isEmpty()) {
            probeCommonFeeds(target)
        } else {
            found.take(MAX_PREVIEWS).map { previewFor(it, doc, target) }
        }
        if (feeds.isEmpty()) {
            throw ApiException(HttpStatus.valueOf(NO_FEEDS_STATUS), "No feeds found on this site")
        }
        return DiscoveryResult(
            baseUrl = target,
            siteTitle = doc.title().ifBlank { null },
            feeds = feeds.take(MAX_PREVIEWS),
        )
    }

    private fun probeCommonFeeds(target: String): List<DiscoveredFeed> = COMMON_FEED_PATHS.asSequence()
        .map { path -> URI(target).resolve(path).toString() }
        .distinct()
        .take(MAX_PATH_PROBES)
        .mapNotNull(::probeFeed)
        .take(MAX_PREVIEWS)
        .toList()

    private fun probeFeed(url: String): DiscoveredFeed? = try {
        val result = feeds.fetch(url)
        val parsed = result.text?.let { parseFeedXml(it, 0L) } ?: return null
        DiscoveredFeed(
            url = url,
            title = parsed.title.ifBlank { "Untitled feed" },
            type = "rss",
            source = "path",
            confidence = PATH_CONFIDENCE,
            recentTitles = parsed.items.take(MAX_TITLES).map { it.title },
            lastPublished = parsed.items.firstOrNull()?.published,
        )
    } catch (_: Exception) {
        null
    }

    private fun previewFor(candidate: FeedCandidate, doc: org.jsoup.nodes.Document, target: String): DiscoveredFeed =
        if (candidate.type == "h-feed") hFeedPreview(candidate, doc, target) else peek(candidate)

    /** h-feed previews come from the already-fetched page; no second fetch. */
    private fun hFeedPreview(candidate: FeedCandidate, doc: org.jsoup.nodes.Document, target: String): DiscoveredFeed {
        val items = HFeedListExtractor().extract(doc, target)
        return DiscoveredFeed(
            url = candidate.url,
            title = candidate.title,
            type = candidate.type,
            source = candidate.source,
            confidence = candidate.confidence,
            recentTitles = items.take(MAX_TITLES).map { it.title },
            lastPublished = items.firstOrNull()?.published,
        )
    }

    private fun peek(candidate: FeedCandidate): DiscoveredFeed = try {
        val result = feeds.fetch(candidate.url)
        val parsed = result.text?.let { parseFeedXml(it, 0L) }
        DiscoveredFeed(
            url = candidate.url,
            title = parsed?.title?.ifBlank { candidate.title } ?: candidate.title,
            type = candidate.type,
            source = candidate.source,
            confidence = candidate.confidence,
            recentTitles = parsed?.items?.take(MAX_TITLES)?.map { it.title } ?: emptyList(),
            lastPublished = parsed?.items?.firstOrNull()?.published,
        )
    } catch (_: Exception) {
        DiscoveredFeed(candidate.url, candidate.title, candidate.type, candidate.source, candidate.confidence)
    }
}
