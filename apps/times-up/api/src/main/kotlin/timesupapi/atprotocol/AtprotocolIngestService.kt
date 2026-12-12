package timesupapi.atprotocol

import org.springframework.cache.annotation.CacheEvict
import org.springframework.stereotype.Service
import org.springframework.transaction.support.TransactionTemplate
import timesupapi.articles.ARTICLE_EXCERPT_CACHE
import timesupapi.articles.ArticleMaintenanceRepo
import timesupapi.articles.ArticleRepo
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.ingest.IngestSync
import timesupapi.ingest.PendingApply
import timesupapi.ingest.saveFeedItems
import timesupapi.platform.ApiException
import timesupapi.storage.BodyStore
import java.time.Instant

/**
 * Poll path for atprotocol feeds: fetch the author's profile feed from the public
 * API and land posts through the shared save pipeline. Remote fetches happen
 * outside any transaction; only the save runs inside one.
 */
@Service
class AtprotocolIngestService(
    private val fetcher: AtprotocolFetcher,
    private val feeds: FeedRepo,
    private val articles: ArticleRepo,
    private val maintenance: ArticleMaintenanceRepo,
    private val pending: PendingApply,
    private val bodyStore: BodyStore,
    private val sync: IngestSync,
    private val transactions: TransactionTemplate,
    private val mirror: timesupapi.silo.SiloMirror,
) {
    @CacheEvict(cacheNames = [ARTICLE_EXCERPT_CACHE], allEntries = true)
    fun ingest(feed: FeedEntity) {
        try {
            ingestActor(feed)
        } catch (err: ApiException) {
            sync.saveError(feed.id!!, cappedMessage(err.message))
        } catch (err: IllegalStateException) {
            sync.saveError(feed.id!!, cappedMessage(err.message))
        } catch (err: IllegalArgumentException) {
            sync.saveError(feed.id!!, cappedMessage(err.message))
        }
    }

    private fun ingestActor(feed: FeedEntity) {
        val did = didOf(feed.xmlUrl)
        val items = normalizeAuthorFeed(authorFeedText(did), System.currentTimeMillis())
        transactions.executeWithoutResult {
            saveFeedItems(feed, items, articles, maintenance, pending, bodyStore, mirror)
            feed.lastScrapeAt = Instant.now()
            feeds.save(feed)
            sync.saveOk(feed.id!!, null, null)
        }
    }

    private fun authorFeedText(did: String): String = fetcher.getJson(
        "$PUBLIC_API/xrpc/app.bsky.feed.getAuthorFeed?actor=${enc(did)}&filter=posts_with_replies&limit=50",
    )

    private fun enc(value: String): String = java.net.URLEncoder.encode(value, java.nio.charset.StandardCharsets.UTF_8)

    private fun cappedMessage(message: String?): String = (message ?: "fetch failed").take(MAX_ERROR_CHARS)

    private companion object {
        const val PUBLIC_API = "https://public.api.bsky.app"
        const val MAX_ERROR_CHARS = 200
    }
}
