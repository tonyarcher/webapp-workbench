package timesupapi.ingest
import org.jsoup.Jsoup
import org.springframework.cache.annotation.CacheEvict
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.support.TransactionTemplate
import org.xml.sax.SAXException
import timesupapi.activitypub.ActivityPubIngestService
import timesupapi.articles.ARTICLE_EXCERPT_CACHE
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleMaintenanceRepo
import timesupapi.articles.ArticleRepo
import timesupapi.atprotocol.AtprotocolIngestService
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.ParsedItem
import timesupapi.feeds.parseFeedXml
import timesupapi.fetch.FeedFetcher
import timesupapi.fetch.PageFetcher
import timesupapi.platform.MAX_ARTICLES_PER_FEED
import timesupapi.reddit.RedditIngestService
import timesupapi.scrape.ScrapeCandidate
import timesupapi.scrape.ScrapeExtraction
import timesupapi.storage.BodyStore
import timesupapi.storage.GzipTextCodec
import timesupapi.websub.WebsubDiscoveryService
import java.time.Instant
import java.util.UUID

/** 304 Not Modified: the feed is unchanged since the stored validators. */
internal fun ArticleEntity.sameContent(other: ArticleEntity): Boolean = title == other.title &&
    link == other.link &&
    summary == other.summary &&
    sameExcerpt(other) &&
    image == other.image &&
    publishedAt == other.publishedAt

/**
 * An offloaded row holds only a head, which may be empty. The object key hashes
 * the full text, so compare fingerprints instead of the local window.
 */
internal fun ArticleEntity.sameExcerpt(other: ArticleEntity): Boolean {
    val key = excerptKey
    if (key == null) return excerpt == other.excerpt
    if (key.endsWith(".txt.gz")) {
        return key.substringAfterLast('/').removeSuffix(".txt.gz") == GzipTextCodec.digestHex(other.excerpt ?: "")
    }
    return excerpt == (other.excerpt ?: "").take(excerpt?.length ?: 0)
}

private const val NOT_MODIFIED = 304
private const val TOO_MANY_REQUESTS = 429
private const val SERVICE_UNAVAILABLE = 503
private const val SCRAPE_KIND = "scrape"
private const val BROWSER_KIND = "browser"
private const val AP_KIND = "activitypub"
private const val ATP_KIND = "atprotocol"
private const val REDDIT_KIND = "reddit"
private const val MAX_SCRAPE_ITEMS = 50

/** Browser-rendered feeds persist through the same scrape path, server-side included. */
internal fun isScrapeFeed(kind: String?): Boolean = kind == SCRAPE_KIND || kind == BROWSER_KIND

/** Permanent redirect to a different URL, or null when nothing moved. Pure for testability. */
internal fun movedFeedUrl(movedPermanently: Boolean, finalUrl: String?, xmlUrl: String): String? =
    if (!movedPermanently) null else finalUrl?.takeIf { it != xmlUrl }

@Service
class IngestService(
    private val feeds: FeedRepo,
    private val articles: ArticleRepo,
    private val maintenance: ArticleMaintenanceRepo,
    private val sync: IngestSync,
    private val pending: PendingApply,
    private val fetcher: FeedFetcher,
    private val pages: PageFetcher,
    private val bodyStore: BodyStore,
    private val transactions: TransactionTemplate,
    private val websub: WebsubDiscoveryService,
    private val activity: ActivityPubIngestService,
    private val atprotocol: AtprotocolIngestService,
    private val reddit: RedditIngestService,
    private val mirror: timesupapi.silo.SiloMirror,
) {
    @CacheEvict(cacheNames = [ARTICLE_EXCERPT_CACHE], allEntries = true)
    fun fetchAndIngest(feedId: UUID) {
        val feed = feeds.findById(feedId).orElse(null) ?: return
        if (feed.sourceKind == AP_KIND) {
            activity.ingest(feed)
            return
        }
        if (feed.sourceKind == ATP_KIND) {
            atprotocol.ingest(feed)
            return
        }
        if (feed.sourceKind == "newsletter") {
            // Synthetic per-sender feeds have no URL to poll; mail arrives
            // through the newsletter inbound endpoint only.
            return
        }
        if (feed.sourceKind == REDDIT_KIND) {
            reddit.ingest(feed)
            return
        }
        if (isScrapeFeed(feed.sourceKind)) {
            // Browser feeds fall back to the plain server fetch here, so they still
            // refresh when no client is open. JS-heavy pages need an open client.
            scrapeAndIngest(feed)
            return
        }
        fetchFeed(feed)
    }

    private fun fetchFeed(feed: FeedEntity) {
        val feedId = feed.id!!
        val meta = sync.meta(feedId)
        try {
            val result = fetcher.fetch(feed.xmlUrl, meta.first, meta.second)
            val movedToUrl = movedFeedUrl(result.movedPermanently, result.finalUrl, feed.xmlUrl)
            transactions.executeWithoutResult {
                applyResult(
                    feed,
                    result.status,
                    result.text,
                    result.etag,
                    result.lastModified,
                    movedToUrl,
                    result.retryAfterSeconds,
                )
            }
        } catch (@Suppress("TooGenericExceptionCaught") err: Exception) {
            sync.saveError(
                feedId,
                (err as? java.lang.reflect.UndeclaredThrowableException)?.cause?.message ?: err.message ?: "error",
            )
        }
    }

    /** A watched page: fetch HTML, then extract and store its item list. */
    @CacheEvict(cacheNames = [ARTICLE_EXCERPT_CACHE], allEntries = true)
    fun scrapeAndIngest(feed: FeedEntity) {
        val url = feed.pageUrl ?: feed.xmlUrl
        try {
            val html = pages.fetchHtml(url)
            transactions.executeWithoutResult { ingestScrapedHtml(feed, html) }
        } catch (err: IllegalStateException) {
            sync.saveError(feed.id!!, err.message ?: "error")
        } catch (err: IllegalArgumentException) {
            sync.saveError(feed.id!!, err.message ?: "error")
        }
    }

    @CacheEvict(cacheNames = [ARTICLE_EXCERPT_CACHE], allEntries = true)
    @Transactional
    fun ingestScrapedHtml(feed: FeedEntity, html: String) {
        val url = feed.pageUrl ?: feed.xmlUrl
        val doc = Jsoup.parse(html, url)
        val candidates = ScrapeExtraction.best(doc, feed.itemSelector).extract(doc, url).take(MAX_SCRAPE_ITEMS)
        ingestScrapedCandidates(feed, candidates)
    }

    @CacheEvict(cacheNames = [ARTICLE_EXCERPT_CACHE], allEntries = true)
    @Transactional
    fun ingestScrapedCandidates(feed: FeedEntity, candidates: List<ScrapeCandidate>) {
        if (candidates.isEmpty()) {
            sync.saveError(feed.id!!, "No articles found on page")
            return
        }
        saveScrapedItems(feed, ScrapeExtraction.items(candidates, System.currentTimeMillis()))
        sync.saveOk(feed.id!!, null, null)
        feed.lastScrapeAt = Instant.now()
        feeds.save(feed)
    }

    /** Browser-rendered items use the same save pipeline as scraped candidates. */
    @CacheEvict(cacheNames = [ARTICLE_EXCERPT_CACHE], allEntries = true)
    @Transactional
    fun ingestClientItems(feed: FeedEntity, items: List<ParsedItem>): Int {
        if (items.isEmpty()) {
            sync.saveError(feed.id!!, "No articles from browser render")
            return 0
        }
        val saved = saveScrapedItems(feed, items)
        sync.saveOk(feed.id!!, null, null)
        feed.lastScrapeAt = Instant.now()
        feeds.save(feed)
        return saved
    }

    private fun saveScrapedItems(feed: FeedEntity, items: List<ParsedItem>): Int =
        saveFeedItems(feed, items, articles, maintenance, pending, bodyStore, mirror)

    @CacheEvict(cacheNames = [ARTICLE_EXCERPT_CACHE], allEntries = true)
    @Transactional
    fun ingestXml(feed: FeedEntity, xml: String) {
        val parsed = parseFeedXml(xml, System.currentTimeMillis())
        if (parsed.hubUrl != null) websub.recordDiscovery(feed, parsed)
        sync.maybeRename(feed, parsed.title)
        sync.maybeUpdateMeta(feed, parsed.siteUrl, parsed.icon)
        val items = parsed.items.sortedByDescending { it.published }.take(MAX_ARTICLES_PER_FEED)
        saveFeedItems(feed, items, articles, maintenance, pending, bodyStore, mirror)
    }

    private fun applyResult(
        feed: FeedEntity,
        status: Int,
        text: String?,
        etag: String?,
        lastModified: String?,
        movedToUrl: String?,
        retryAfterSeconds: Long? = null,
    ) {
        if (status == TOO_MANY_REQUESTS || status == SERVICE_UNAVAILABLE) {
            sync.saveError(feed.id!!, "HTTP $status", retryAfterSeconds)
            return
        }
        if (status == NOT_MODIFIED) {
            sync.saveNotModified(feed.id!!, etag, lastModified, movedToUrl)
            return
        }
        if (text == null) return
        ingestXml(feed, text)
        sync.saveOk(feed.id!!, etag, lastModified, movedToUrl)
    }
}
