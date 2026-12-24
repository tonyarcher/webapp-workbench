package timesupapi.interests

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.support.TransactionSynchronization
import org.springframework.transaction.support.TransactionSynchronizationManager
import timesupapi.articles.ArticlePickRepo
import timesupapi.articles.ArticleStateRepo
import timesupapi.boards.SavedSearchRepo
import timesupapi.boards.clearDeletedScope
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.ingest.IngestSync
import timesupapi.platform.ApiException
import timesupapi.platform.domainOf
import timesupapi.platform.safeHttpUrl
import timesupapi.poller.FeedPoller
import timesupapi.storage.ArticleBodyRepo
import timesupapi.storage.BodyObjectClient
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.UUID

private const val CONFIRM_TOKEN = "approve"
private const val MAX_TITLE = 200
private const val LINKED_CONFIDENCE = 0.8
private val UNDO_WINDOW: Duration = Duration.ofMinutes(10)

data class SourceApprovalPreview(
    val wouldCreate: Boolean,
    val feedUrl: String,
    val title: String,
    val host: String,
    val reason: String,
    val confirmToken: String,
    val undoWindowSeconds: Long,
)

data class SourceApprovalResult(val feedId: String, val created: Boolean, val approvalId: String, val undoUntil: Long)

private fun scheduleBodyCleanup(storageKeys: List<String>, bodies: ArticleBodyRepo, objects: BodyObjectClient) {
    if (storageKeys.isEmpty()) return
    val cleanup = {
        storageKeys.forEach { key ->
            try {
                if (bodies.countByStorageKey(key) ==
                    0L
                ) {
                    objects.delete(key)
                }
            } catch (_: Exception) {}
        }
    }
    if (!TransactionSynchronizationManager.isSynchronizationActive()) {
        cleanup()
        return
    }
    TransactionSynchronizationManager.registerSynchronization(
        object : TransactionSynchronization {
            override fun afterCommit() = cleanup()
        },
    )
}

private fun backgroundFeed(url: String, host: String, title: String) = FeedEntity(
    xmlUrl = url,
    siteUrl = "https://" + host,
    title = title,
    connectorId = "rss",
    connectorVersion = "1",
)

private fun approvalRow(
    userId: UUID,
    sourceId: UUID,
    feedId: UUID,
    feedUrl: String,
    created: Boolean,
    approvedAt: Instant,
) = SourceApprovalEntity(
    userId = userId,
    sourceId = sourceId,
    feedId = feedId,
    feedUrl = feedUrl,
    created = created,
    approvedAt = approvedAt,
)

/**
 * Approves a source feed as a background input. It creates/reuses a global
 * feed row and sync row, but deliberately creates no user subscription or
 * folder membership. R24 adds a read-only preview and a short undo window.
 */
@Service
class ApprovalService(
    private val sources: SourceService,
    private val feeds: FeedRepo,
    private val sync: IngestSync,
    private val poller: FeedPoller,
    private val approvals: SourceApprovalRepo,
    private val articles: ArticlePickRepo,
    private val states: ArticleStateRepo,
    private val bodies: ArticleBodyRepo,
    private val bodyObjects: BodyObjectClient,
    private val savedSearches: SavedSearchRepo,
) {
    internal var clock: Clock = Clock.systemUTC()

    fun preview(userId: UUID, sourceId: UUID, feedUrl: String, title: String): SourceApprovalPreview {
        val source = requireSource(userId, sourceId)
        val url = requireMatchingFeed(source, feedUrl)
        val host = requireResolvedHost(source)
        val existing = feeds.findByXmlUrl(url)
        return SourceApprovalPreview(
            wouldCreate = existing == null,
            feedUrl = url,
            title = title.trim().ifEmpty { source.label }.take(MAX_TITLE),
            host = host,
            reason = if (existing == null) "Create a background source feed" else "Reuse the existing global feed",
            confirmToken = CONFIRM_TOKEN,
            undoWindowSeconds = UNDO_WINDOW.seconds,
        )
    }

    @Transactional
    fun approve(userId: UUID, sourceId: UUID, feedUrl: String, title: String, confirm: String): SourceApprovalResult {
        requireConfirm(confirm)
        val source = requireSource(userId, sourceId)
        val url = requireMatchingFeed(source, feedUrl)
        val host = requireResolvedHost(source)
        val cleanTitle = title.trim().ifEmpty { source.label }.take(MAX_TITLE)
        val existing = feeds.findByXmlUrl(url)
        val feed = existing ?: feeds.save(backgroundFeed(url, host, cleanTitle))
        val feedId = requireNotNull(feed.id)
        sync.ensureRow(feedId)
        sources.linkFeed(userId, sourceId, feedId, host, maxOf(source.confidence, LINKED_CONFIDENCE))
        queueAfterCommit(feedId)
        val approval = approvals.save(approvalRow(userId, sourceId, feedId, url, existing == null, clock.instant()))
        return SourceApprovalResult(feedId.toString(), existing == null, approval.id.toString(), undoUntil())
    }

    @Transactional
    fun undo(userId: UUID, approvalId: UUID): Boolean {
        val approval = requireUndoable(userId, approvalId)
        val articleIds = articles.findIdsByFeedId(approval.feedId)
        if (articleIds.isNotEmpty() && states.countByArticleIdIn(articleIds) > 0) {
            throw ApiException(HttpStatus.CONFLICT, "source feed has reading state")
        }
        val storageKeys = bodies.findStorageKeysByArticleIds(articleIds).filterNotNull().distinct()
        sources.unlinkFeed(userId, approval.sourceId, approval.feedId)
        savedSearches.clearDeletedScope("feed", approval.feedId)
        feeds.deleteById(approval.feedId)
        scheduleBodyCleanup(storageKeys, bodies, bodyObjects)
        approval.undoneAt = clock.instant()
        approvals.save(approval)
        return true
    }

    private fun requireUndoable(userId: UUID, approvalId: UUID): SourceApprovalEntity {
        val approval = approvals.findByUserIdAndId(userId, approvalId)
            ?: throw ApiException(HttpStatus.NOT_FOUND, "no such approval")
        val rejection = when {
            approval.undoneAt != null -> "approval already undone"
            !approval.created -> "pre-existing feed was kept"
            !clock.instant().isBefore(approval.approvedAt.plus(UNDO_WINDOW)) -> "undo window expired"
            else -> null
        }
        if (rejection != null) throw ApiException(HttpStatus.CONFLICT, rejection)
        return approval
    }

    private fun undoUntil(): Long = clock.instant().plus(UNDO_WINDOW).toEpochMilli()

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
