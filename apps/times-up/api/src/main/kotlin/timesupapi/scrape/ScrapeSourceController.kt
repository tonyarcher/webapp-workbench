package timesupapi.scrape
import org.jsoup.Jsoup
import org.jsoup.nodes.Document
import org.springframework.http.HttpStatus
import org.springframework.transaction.support.TransactionTemplate
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedJson
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionEntity
import timesupapi.feeds.SubscriptionRepo
import timesupapi.fetch.PageFetcher
import timesupapi.ingest.IngestService
import timesupapi.ingest.IngestSync
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.platform.safeHttpUrl
import timesupapi.platform.toJson
import java.net.URI
import java.util.UUID

data class CreateScrapeSourceBody(
    val url: String? = null,
    val selector: String? = null,
    val title: String? = null,
    val urls: List<String>? = null,
    val browser: Boolean? = null,
)

/** Turns a watched page into a normal subscribed feed, with scrape provenance. */
@RestController
class ScrapeSourceController(
    private val user: IdentityUser,
    private val feeds: FeedRepo,
    private val subs: SubscriptionRepo,
    private val sync: IngestSync,
    private val ingest: IngestService,
    private val pages: PageFetcher,
    private val transactions: TransactionTemplate,
    private val policies: timesupapi.policy.SourcePolicyService,
    private val audit: timesupapi.policy.AuditService,
) {
    @PostMapping("/sources", headers = ["X-Api-Version=1"])
    fun create(@RequestBody body: CreateScrapeSourceBody): FeedJson {
        val url = safeHttpUrl(body.url)
            ?: throw ApiException(HttpStatus.BAD_REQUEST, "Invalid page URL (must be http/https)")
        val kind = if (body.browser == true) "browser" else "scrape"
        policies.checkFollow(user.id, kind, URI(url).host)
        val doc = fetchDoc(url)
        val title = body.title?.trim()?.takeIf { it.isNotEmpty() } ?: doc.title().ifBlank { URI(url).host }
        val selector = body.selector?.trim()?.ifEmpty { null }
        val chosen = selectedCandidates(doc, url, selector, body.urls)
        val feed = subscribeNewFeed(url, title, selector, body.browser == true, chosen)
        audit.record(user.id, "follow.$kind", URI(url).host ?: url)
        return feed.toJson(
            emptyList(),
            0,
            null,
            null,
            sourceKind = feed.sourceKind,
            itemSelector = feed.itemSelector,
            pageUrl = feed.pageUrl,
        )
    }

    private fun subscribeNewFeed(
        url: String,
        title: String,
        selector: String?,
        browser: Boolean,
        chosen: List<ScrapeCandidate>,
    ): FeedEntity {
        lateinit var feed: FeedEntity
        transactions.executeWithoutResult {
            feed = findOrCreate(url, title, selector, browser)
            subscribe(feed.id!!)
            sync.ensureRow(feed.id!!)
            ingest.ingestScrapedCandidates(feed, chosen)
        }
        return feed
    }

    private fun selectedCandidates(
        doc: Document,
        url: String,
        selector: String?,
        urls: List<String>?,
    ): List<ScrapeCandidate> {
        val found = ScrapeExtraction.best(doc, selector).extract(doc, url)
        val chosen = if (urls.isNullOrEmpty()) found else found.filter { it.url in urls }
        if (chosen.isEmpty()) {
            throw ApiException(HttpStatus.BAD_REQUEST, "None of the selected articles were found on the page")
        }
        return chosen
    }

    private fun fetchDoc(url: String): Document = try {
        Jsoup.parse(pages.fetchHtml(url), url)
    } catch (err: IllegalStateException) {
        throw ApiException(HttpStatus.BAD_REQUEST, "Could not fetch page: ${err.message ?: "error"}", err)
    }

    private fun findOrCreate(url: String, title: String, selector: String?, browser: Boolean): FeedEntity {
        val kind = if (browser) "browser" else "scrape"
        // Feeds are one global row per URL (unique xmlUrl): an existing feed wins
        // whatever its kind, and the caller sees the actual kind in the response.
        // Saving a second row for the same URL would violate the unique constraint.
        return feeds.findByXmlUrl(url)
            ?: feeds.save(
                FeedEntity(
                    xmlUrl = url,
                    title = title,
                    sourceKind = kind,
                    connectorId = "scrape",
                    connectorVersion = "1",
                    pageUrl = url,
                    itemSelector = selector,
                ),
            )
    }

    private fun subscribe(feedId: UUID) {
        if (!subs.existsByUserIdAndFeedId(user.id, feedId)) {
            subs.save(SubscriptionEntity(userId = user.id, feedId = feedId))
        }
    }
}
