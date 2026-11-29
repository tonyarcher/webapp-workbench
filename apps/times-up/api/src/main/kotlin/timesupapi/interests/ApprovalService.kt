package timesupapi.interests

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.support.TransactionSynchronization
import org.springframework.transaction.support.TransactionSynchronizationManager
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.ingest.IngestSync
import timesupapi.platform.ApiException
import timesupapi.platform.domainOf
import timesupapi.platform.safeHttpUrl
import timesupapi.poller.FeedPoller
import java.util.UUID

private const val CONFIRM_TOKEN = "approve"
private const val MAX_TITLE = 200
private const val LINKED_CONFIDENCE = 0.8

data class SourceApprovalResult(val feedId: String, val created: Boolean)

/**
 * Approves a source feed as a background input. It creates/reuses a global
 * feed row and sync row, but deliberately creates no user subscription or
 * folder membership. Selected articles surface through source picks instead
 * of filling the reader's normal feed lists.
 */
@Service
class ApprovalService(
    private val sources: SourceService,
    private val feeds: FeedRepo,
    private val sync: IngestSync,
    private val poller: FeedPoller,
) {
    @Transactional
    fun approve(userId: UUID, sourceId: UUID, feedUrl: String, title: String, confirm: String): SourceApprovalResult {
        requireConfirm(confirm)
        val source = requireSource(userId, sourceId)
        val url = requireMatchingFeed(source, feedUrl)
        val host = requireResolvedHost(source)
        val cleanTitle = title.trim().ifEmpty { source.label }.take(MAX_TITLE)
        val existing = feeds.findByXmlUrl(url)
        val feed = existing ?: feeds.save(
            FeedEntity(
                xmlUrl = url,
                siteUrl = "https://" + host,
                title = cleanTitle,
                connectorId = "rss",
                connectorVersion = "1",
            ),
        )
        val feedId = requireNotNull(feed.id)
        sync.ensureRow(feedId)
        sources.linkFeed(userId, sourceId, feedId, host, maxOf(source.confidence, LINKED_CONFIDENCE))
        queueAfterCommit(feedId)
        return SourceApprovalResult(feedId.toString(), existing == null)
    }

    private fun queueAfterCommit(feedId: UUID) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            poller.queue(listOf(feedId))
            return
        }
        TransactionSynchronizationManager.registerSynchronization(
            object : TransactionSynchronization {
                override fun afterCommit() {
                    poller.queue(listOf(feedId))
                }
            },
        )
    }

    private fun requireConfirm(confirm: String) {
        if (confirm != CONFIRM_TOKEN) throw ApiException(HttpStatus.BAD_REQUEST, "confirm must equal $CONFIRM_TOKEN")
    }

    private fun requireSource(userId: UUID, sourceId: UUID): SourceEntity =
        sources.get(userId, sourceId) ?: throw ApiException(HttpStatus.NOT_FOUND, "no such source")

    private fun requireMatchingFeed(source: SourceEntity, feedUrl: String): String {
        val url = safeHttpUrl(feedUrl) ?: throw ApiException(HttpStatus.BAD_REQUEST, "invalid feed URL")
        if (domainOf(url) != requireResolvedHost(source)) {
            throw ApiException(HttpStatus.BAD_REQUEST, "feed URL does not match source host")
        }
        return url
    }

    private fun requireResolvedHost(source: SourceEntity): String =
        source.host ?: throw ApiException(HttpStatus.CONFLICT, "source is not resolved")
}
