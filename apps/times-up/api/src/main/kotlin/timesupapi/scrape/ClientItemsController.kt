package timesupapi.scrape
import org.springframework.http.HttpStatus
import org.springframework.transaction.support.TransactionTemplate
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.ParsedItem
import timesupapi.feeds.SubscriptionRepo
import timesupapi.ingest.IngestService
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.platform.isUuid
import timesupapi.platform.safeHttpUrl
import java.util.UUID

data class ClientItemBody(
    val guid: String? = null,
    val title: String? = null,
    val link: String? = null,
    val summary: String? = null,
    val content: String? = null,
    val published: Long? = null,
)

data class ClientItemsBody(val items: List<ClientItemBody>? = null)

data class ClientItemsResult(val saved: Int)

private const val MAX_CLIENT_ITEMS = 50
private const val BROWSER_KIND = "browser"

/** Items rendered in the reader's own browser, saved through the shared scrape pipeline. */
@RestController
class ClientItemsController(
    private val user: IdentityUser,
    private val feeds: FeedRepo,
    private val subs: SubscriptionRepo,
    private val ingest: IngestService,
    private val transactions: TransactionTemplate,
) {
    @PostMapping("/feeds/{id}/client-items", headers = ["X-Api-Version=1"])
    fun submit(@PathVariable id: String, @RequestBody body: ClientItemsBody): ClientItemsResult {
        val feed = subscribedFeed(id)
        if (feed.sourceKind != BROWSER_KIND) {
            throw ApiException(HttpStatus.BAD_REQUEST, "Feed is not a browser-rendered source")
        }
        val items = (body.items ?: emptyList()).take(MAX_CLIENT_ITEMS).mapNotNull { toParsed(it) }
        var saved = 0
        transactions.executeWithoutResult { saved = ingest.ingestClientItems(feed, items) }
        return ClientItemsResult(saved = saved)
    }

    /** Unknown ids and other readers' feeds both answer 404, with no oracle between them. */
    private fun subscribedFeed(id: String): FeedEntity {
        val feedId = if (isUuid(id)) UUID.fromString(id) else null
        val feed = feedId?.let { feeds.findById(it).orElse(null) }
        if (feed == null || !subs.existsByUserIdAndFeedId(user.id, feed.id!!)) {
            throw ApiException(HttpStatus.NOT_FOUND, "Feed not found")
        }
        return feed
    }

    private fun toParsed(item: ClientItemBody): ParsedItem? {
        val title = item.title?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        val link = safeHttpUrl(item.link) ?: return null
        val published = item.published?.takeIf { it > 0 } ?: System.currentTimeMillis()
        val guid = item.guid?.trim()?.takeIf { it.isNotEmpty() } ?: link
        return ParsedItem(
            guid = guid,
            title = title,
            published = published,
            link = link,
            summary = item.summary,
            content = item.content,
        )
    }
}
