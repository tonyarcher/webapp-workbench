package timesupapi.reddit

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
 * Poll path for reddit feeds: fetch the stored listing JSON through the
 * app-only client and land posts through the shared save pipeline. Remote
 * fetches happen outside any transaction; only the save runs inside one.
 */
@Service
class RedditIngestService(
    private val client: RedditClient,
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
            ingestListing(feed)
        } catch (err: ApiException) {
            sync.saveError(feed.id!!, cappedMessage(err.message))
        } catch (err: IllegalStateException) {
            sync.saveError(feed.id!!, cappedMessage(err.message))
        } catch (err: IllegalArgumentException) {
            sync.saveError(feed.id!!, cappedMessage(err.message))
        }
    }

    private fun ingestListing(feed: FeedEntity) {
        val items = normalizeListing(client.getJson(feed.xmlUrl), System.currentTimeMillis())
        transactions.executeWithoutResult {
            saveFeedItems(feed, items, articles, maintenance, pending, bodyStore, mirror)
            feed.lastScrapeAt = Instant.now()
            feeds.save(feed)
            sync.saveOk(feed.id!!, null, null)
        }
    }

    private fun cappedMessage(message: String?): String = (message ?: "fetch failed").take(MAX_ERROR_CHARS)

    private companion object {
        const val MAX_ERROR_CHARS = 200
    }
}
