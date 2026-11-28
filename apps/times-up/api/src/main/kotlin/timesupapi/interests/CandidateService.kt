package timesupapi.interests

import org.springframework.stereotype.Service
import timesupapi.scrape.FeedDiscoveryService

data class CandidateFeed(
    val label: String,
    val host: String,
    val url: String,
    val title: String,
    val type: String,
    val confidence: Float,
    val recentTitles: List<String> = emptyList(),
    val lastPublished: Long? = null,
)

data class CandidateResult(val label: String, val host: String?, val feeds: List<CandidateFeed>)

/** Read-only feed discovery for an already-resolved source. No subscriptions are created. */
@Service
class CandidateService(private val discovery: FeedDiscoveryService) {
    fun forSource(source: SourceEntity): CandidateResult {
        val host = source.host ?: return CandidateResult(source.label, null, emptyList())
        val feeds = try {
            discovery.discover("https://$host").feeds.map { feed ->
                CandidateFeed(
                    label = source.label,
                    host = host,
                    url = feed.url,
                    title = feed.title,
                    type = feed.type,
                    confidence = feed.confidence,
                    recentTitles = feed.recentTitles,
                    lastPublished = feed.lastPublished,
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
        return CandidateResult(source.label, host, feeds)
    }
}
