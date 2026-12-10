package timesupapi.activitypub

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

private const val NOT_MODIFIED = 304
private const val MAX_ERROR_CHARS = 200

/**
 * Poll path for activitypub feeds: refetch the actor document every poll (one
 * extra GET) so renamed actors and moved outboxes are picked up, then ingest
 * the outbox first page through the shared save pipeline. Failures record a
 * sync error on the feed; poller fallback is the plain HTTP fetch itself.
 */
@Service
class ActivityPubIngestService(
    private val resolver: ActivityPubResolver,
    private val fetcher: ActivityPubFetcher,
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
            // Bad outbox/redirect URLs surface as IllegalArgument from the pinned
            // transport; record them like other fetch failures, never escape.
            sync.saveError(feed.id!!, cappedMessage(err.message))
        }
    }

    private fun ingestActor(feed: FeedEntity) {
        val actor = resolver.fetchActor(feed.xmlUrl)
        val meta = sync.meta(feed.id!!)
        val outbox = fetcher.getJson(actor.outboxUrl, meta.first, meta.second)
        if (outbox.status == NOT_MODIFIED) {
            sync.saveOk(feed.id!!, outbox.etag, outbox.lastModified)
            return
        }
        val pageText = pageTextOf(outbox.bodyText) ?: run {
            sync.saveError(feed.id!!, "empty outbox response")
            return
        }
        val items = normalizeOutbox(pageText, { url -> noteText(url) }, actor.handle, System.currentTimeMillis())
        transactions.executeWithoutResult {
            sync.maybeRename(feed, actor.displayName)
            saveFeedItems(feed, items, articles, maintenance, pending, bodyStore, mirror)
            feed.lastScrapeAt = Instant.now()
            feeds.save(feed)
            sync.saveOk(feed.id!!, outbox.etag, outbox.lastModified)
        }
    }

    /** Follows a linked first page exactly once; inline pages pass through. */
    private fun pageTextOf(body: String?): String? {
        if (body.isNullOrBlank()) return null
        val first = outboxFirstPageUrl(body) ?: return body
        return runCatching { fetcher.getJson(first).bodyText }.getOrNull()?.takeIf { it.isNotBlank() } ?: body
    }

    private fun noteText(url: String): String? = runCatching { fetcher.getJson(url).bodyText }.getOrNull()
}

private fun cappedMessage(message: String?): String = (message ?: "fetch failed").take(MAX_ERROR_CHARS)
