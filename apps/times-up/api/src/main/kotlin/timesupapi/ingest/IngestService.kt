package timesupapi.ingest
import org.jsoup.Jsoup
import org.springframework.cache.annotation.CacheEvict
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.support.TransactionTemplate
import org.xml.sax.SAXException
import timesupapi.articles.ARTICLE_EXCERPT_CACHE
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleMaintenanceRepo
import timesupapi.articles.ArticleRepo
import timesupapi.articles.EngagementInput
import timesupapi.articles.contentEngagement
import timesupapi.articles.excerptOf
import timesupapi.articles.makeArticleId
import timesupapi.articles.normalizeLink
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.ParsedItem
import timesupapi.feeds.firstImageUrl
import timesupapi.feeds.parseFeedXml
import timesupapi.fetch.FeedFetcher
import timesupapi.fetch.PageFetcher
import timesupapi.platform.MAX_ARTICLES_PER_FEED
import timesupapi.platform.MAX_CONTENT_BYTES
import timesupapi.platform.domainOf
import timesupapi.platform.sanitizeHtml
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
private const val SCRAPE_KIND = "scrape"
private const val BROWSER_KIND = "browser"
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
) {
    @CacheEvict(cacheNames = [ARTICLE_EXCERPT_CACHE], allEntries = true)
    fun fetchAndIngest(feedId: UUID) {
        val feed = feeds.findById(feedId).orElse(null) ?: return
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
                applyResult(feed, result.status, result.text, result.etag, result.lastModified, movedToUrl)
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

    private fun saveScrapedItems(feed: FeedEntity, items: List<ParsedItem>): Int {
        val links = items.mapNotNull { saveItem(feed, it) }
        if (links.isNotEmpty()) maintenance.updatePopularity(feed.id!!, links.toTypedArray())
        maintenance.updateLonelyHot(feed.id!!)
        maintenance.pruneFeed(feed.id!!, MAX_ARTICLES_PER_FEED)
        pending.applyForFeed(feed.id!!)
        return links.size
    }

    @CacheEvict(cacheNames = [ARTICLE_EXCERPT_CACHE], allEntries = true)
    @Transactional
    fun ingestXml(feed: FeedEntity, xml: String) {
        val parsed = parseFeedXml(xml, System.currentTimeMillis())
        if (parsed.hubUrl != null) websub.recordDiscovery(feed, parsed)
        sync.maybeRename(feed, parsed.title)
        sync.maybeUpdateMeta(feed, parsed.siteUrl, parsed.icon)
        val items = parsed.items.sortedByDescending { it.published }.take(MAX_ARTICLES_PER_FEED)
        val links = items.mapNotNull { saveItem(feed, it) }
        if (links.isNotEmpty()) maintenance.updatePopularity(feed.id!!, links.toTypedArray())
        maintenance.updateLonelyHot(feed.id!!)
        maintenance.pruneFeed(feed.id!!, MAX_ARTICLES_PER_FEED)
        pending.applyForFeed(feed.id!!)
    }

    private fun applyResult(
        feed: FeedEntity,
        status: Int,
        text: String?,
        etag: String?,
        lastModified: String?,
        movedToUrl: String?,
    ) {
        if (status == NOT_MODIFIED) {
            sync.saveNotModified(feed.id!!, etag, lastModified, movedToUrl)
            return
        }
        if (text == null) return
        ingestXml(feed, text)
        sync.saveOk(feed.id!!, etag, lastModified, movedToUrl)
    }

    private fun saveItem(feed: FeedEntity, item: ParsedItem): String? {
        val html = truncatedHtml(item)
        val link = item.link
        val norm = link?.let { normalizeLink(it) }
        val entity = toEntity(feed, item, html, link, norm)
        val existing = articles.findByFeedIdAndGuid(feed.id!!, item.guid)
        if (existing == null) {
            // Full-text extraction is on-demand. Poller ingest stores the feed
            // body only, so one feed cannot trigger hundreds of page fetches.
            entity.excerpt = excerptOf(html)
            entity.image = firstImageUrl(html, entity.link)
            articles.save(entity)
            bodyStore.put(entity.id, html)
            return norm
        }
        // The stored body may be the one-time full-text extraction, which the
        // feed excerpt cannot reproduce. Keep it and refresh list-level fields.
        val stored = bodyStore.get(existing.id)?.takeIf { it.isNotBlank() }
        val body = stored ?: html
        entity.excerpt = excerptOf(body)
        entity.image = firstImageUrl(body, entity.link)
        // A poll that finds the same story with the same fields must not rewrite
        // the row: that churns writes and can reset extracted article metadata.
        if (existing.sameContent(entity)) return null
        articles.save(entity)
        bodyStore.put(entity.id, body)
        return norm
    }
}

internal fun toEntity(feed: FeedEntity, item: ParsedItem, html: String, link: String?, norm: String?): ArticleEntity {
    val engagement = contentEngagement(
        EngagementInput(item.title, html, item.summary, item.author, item.media),
    )
    val entity = ArticleEntity(
        id = makeArticleId(feed.id!!.toString(), item.guid),
        feedId = feed.id!!,
        guid = item.guid,
        title = item.title.ifEmpty { "(untitled)" },
        link = link,
        normLink = norm,
        domain = link?.let { domainOf(it) }?.ifEmpty { null },
        author = item.author,
        summary = item.summary,
        excerpt = excerptOf(html),
        image = firstImageUrl(html, link),
        comments = item.comments,
        publishedAt = Instant.ofEpochMilli(item.published),
        fetchedAt = Instant.now(),
        engagement = engagement.toFloat(),
    )
    applyProvenance(entity, feed, norm, link)
    return entity
}

private fun truncatedHtml(item: ParsedItem): String {
    val raw = item.content ?: item.summary.orEmpty()
    var html = sanitizeHtml(raw)
    if (html.length > MAX_CONTENT_BYTES) html = html.take(MAX_CONTENT_BYTES)
    if (item.media != null && firstImageUrl(html, item.link) != item.media) {
        html = sanitizeHtml("""<img src="${item.media}" alt="">""") + html
    }
    return html
}

private fun applyProvenance(entity: ArticleEntity, feed: FeedEntity, norm: String?, link: String?) {
    entity.sourceKind = if (isScrapeFeed(feed.sourceKind)) "scrape" else "rss"
    entity.connectorId = feed.connectorId ?: feed.sourceKind
    entity.connectorVersion = feed.connectorVersion ?: "1"
    entity.canonicalUrl = norm
    entity.sourceUrl = link
    entity.fetchMode = if (isScrapeFeed(feed.sourceKind)) "scrape" else "poll"
}
