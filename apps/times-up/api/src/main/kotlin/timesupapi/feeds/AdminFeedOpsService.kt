package timesupapi.feeds

import org.springframework.data.domain.PageRequest
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.boards.SavedSearchRepo
import timesupapi.boards.clearDeletedScope
import timesupapi.platform.ApiException
import timesupapi.policy.AuditService
import timesupapi.poller.FeedPoller
import java.net.URI
import java.security.MessageDigest
import java.time.Clock
import java.time.Instant
import java.util.UUID

data class FeedOpsJson(
    val feedId: UUID,
    val title: String,
    val host: String,
    val lastFetchedAt: Long?,
    val lastError: String?,
    val consecutiveFailures: Int,
    val nextAttemptAt: Long?,
    val hasEtag: Boolean,
    val hasLastModified: Boolean,
    val paused: Boolean,
    val movedToUrlPresent: Boolean,
    val articleCount: Long,
)

data class FeedOpsSummaryJson(
    val totalFeeds: Long,
    val pausedCount: Long,
    val failingCount: Long,
    val movedCount: Long,
    val stalest: List<FeedOpsJson>,
)

data class BulkRemovePreviewJson(
    val feedCount: Int,
    val subscriptionCount: Long,
    val articleCount: Long,
    val confirmToken: String,
)

private const val MAX_PAGE = 100
private const val TOKEN_BUCKET_SECONDS = 900L
private const val MAX_ERROR_CHARS = 200
private const val TOKEN_CHARS = 32

/**
 * Q5 operator feed-pool surface: per-feed ops rows, pause/resume, forced
 * refetch via the poller queue, moved-URL accept/skip, and dry-run-first
 * bulk removal. Feed URLs are never exposed whole (host only); errors are
 * truncated with URLs stripped. Every action writes one audit line.
 */
@Service
class AdminFeedOpsService(
    private val feeds: FeedRepo,
    private val syncRows: FeedSyncRepo,
    private val subs: SubscriptionRepo,
    private val poller: FeedPoller,
    private val audit: AuditService,
    private val memberships: MembershipService,
    private val savedSearches: SavedSearchRepo,
) {
    internal var clock: Clock = Clock.systemUTC()

    fun listOps(feedIds: List<UUID>): List<FeedOpsJson> {
        val feedMap = feeds.findAllById(feedIds).associateBy { it.id }
        val syncMap = syncRows.findAllById(feedIds).associateBy { it.feedId }
        val counts = feeds.articleCounts(feedIds).associate { it.feedId to it.articleCount }
        return feedIds.mapNotNull { id -> feedMap[id]?.let { feed -> toOps(feed, syncMap[id], counts[id] ?: 0L) } }
    }

    fun summary(limit: Int): FeedOpsSummaryJson {
        val bounded = limit.coerceIn(1, MAX_PAGE)
        val stalestIds = syncRows.findAllByOrderByLastFetchedAtAsc(PageRequest.of(0, bounded)).map { it.feedId }
        return FeedOpsSummaryJson(
            totalFeeds = feeds.count(),
            pausedCount = syncRows.countByPausedTrue(),
            failingCount = syncRows.countByConsecutiveFailuresGreaterThan(0),
            movedCount = syncRows.countByMovedToUrlIsNotNull(),
            stalest = listOps(stalestIds),
        )
    }

    @Transactional
    fun setPaused(userId: UUID, feedId: UUID, paused: Boolean) {
        requireFeed(feeds, feedId)
        val row = syncRows.findById(feedId).orElse(null) ?: FeedSyncEntity(feedId = feedId)
        row.paused = paused
        syncRows.save(row)
        audit.record(userId, if (paused) "admin.feeds.pause" else "admin.feeds.resume", "feed=$feedId")
    }

    fun refetch(userId: UUID, feedId: UUID) {
        requireFeed(feeds, feedId)
        poller.queue(listOf(feedId))
        audit.record(userId, "admin.feeds.refetch", "feed=$feedId")
    }

    @Transactional
    fun acceptMoved(userId: UUID, feedId: UUID) {
        val feed = requireFeed(feeds, feedId)
        val row = syncRows.findById(feedId).orElse(null)
        val moved = row?.movedToUrl ?: throw ApiException(HttpStatus.NOT_FOUND, "feed has no moved URL")
        val existing = feeds.findByXmlUrl(moved)
        if (existing != null && existing.id != feedId) {
            throw ApiException(HttpStatus.CONFLICT, "moved URL already exists as another feed")
        }
        feed.xmlUrl = moved
        feeds.save(feed)
        val sync = requireNotNull(row)
        sync.movedToUrl = null
        sync.etag = null
        sync.lastModified = null
        sync.nextAttemptAt = null
        syncRows.save(sync)
        audit.record(userId, "admin.feeds.movedAccept", "feed=$feedId")
    }

    @Transactional
    fun skipMoved(userId: UUID, feedId: UUID) {
        requireFeed(feeds, feedId)
        val row = syncRows.findById(feedId).orElse(null)
            ?: throw ApiException(HttpStatus.NOT_FOUND, "feed has no moved URL")
        if (row.movedToUrl == null) throw ApiException(HttpStatus.NOT_FOUND, "feed has no moved URL")
        row.movedToUrl = null
        syncRows.save(row)
        audit.record(userId, "admin.feeds.movedSkip", "feed=$feedId")
    }

    /** Feeds with a moved URL, stalest first (dedicated query; not a stalest-window filter). */
    fun movedList(limit: Int): List<FeedOpsJson> {
        val bounded = limit.coerceIn(1, MAX_PAGE)
        val ids = syncRows.findByMovedToUrlIsNotNull(PageRequest.of(0, bounded)).map { it.feedId }
        return listOps(ids).filter { it.movedToUrlPresent }
    }

    fun previewBulkRemove(feedIds: List<UUID>): BulkRemovePreviewJson {
        val ids = feedIds.distinct()
        val found = feeds.findAllById(ids).mapNotNull { it.id }.toSet()
        if (found.isEmpty()) throw ApiException(HttpStatus.BAD_REQUEST, "no feeds matched")
        val subscriptionCount = found.sumOf { subs.countByFeedId(it) }
        val articleCount = feeds.articleCounts(found).sumOf { it.articleCount }
        return BulkRemovePreviewJson(found.size, subscriptionCount, articleCount, confirmToken(found, clock.instant()))
    }

    @Transactional
    fun applyBulkRemove(userId: UUID, feedIds: List<UUID>, token: String) {
        val ids = feedIds.distinct()
        val found = feeds.findAllById(ids).mapNotNull { it.id }.toSet()
        if (found.isEmpty()) throw ApiException(HttpStatus.BAD_REQUEST, "no feeds matched")
        if (token != confirmToken(found, clock.instant())) {
            throw ApiException(HttpStatus.BAD_REQUEST, "confirmation token mismatch")
        }
        for (feedId in found) {
            subs.findByFeedId(feedId).forEach { sub -> memberships.removeOwnMemberships(sub.userId, feedId) }
            subs.deleteByFeedId(feedId)
            savedSearches.clearDeletedScope("feed", feedId)
            feeds.findById(feedId).ifPresent { feeds.delete(it) }
        }
        audit.record(userId, "admin.feeds.bulkRemove", "feeds=${found.size}")
    }
}
private fun requireFeed(feeds: FeedRepo, feedId: UUID): FeedEntity =
    feeds.findById(feedId).orElse(null) ?: throw ApiException(HttpStatus.NOT_FOUND, "feed not found")

private fun toOps(feed: FeedEntity, sync: FeedSyncEntity?, articleCount: Long): FeedOpsJson = FeedOpsJson(
    feedId = requireNotNull(feed.id),
    title = feed.title,
    host = hostOf(feed.xmlUrl),
    lastFetchedAt = sync?.lastFetchedAt?.toEpochMilli(),
    lastError = sync?.lastError?.let { sanitize(it) },
    consecutiveFailures = sync?.consecutiveFailures ?: 0,
    nextAttemptAt = sync?.nextAttemptAt?.toEpochMilli(),
    hasEtag = !sync?.etag.isNullOrBlank(),
    hasLastModified = !sync?.lastModified.isNullOrBlank(),
    paused = sync?.paused == true,
    movedToUrlPresent = sync?.movedToUrl != null,
    articleCount = articleCount,
)

private fun hostOf(url: String): String = try {
    URI(url).host?.lowercase() ?: ""
} catch (_: Exception) {
    ""
}

private fun sanitize(message: String): String = message.replace(Regex("https?://\\S+"), "<url>").take(MAX_ERROR_CHARS)

/** Stateless confirm token bound to the id set and a 15-minute bucket. */
private fun confirmToken(feedIds: Set<UUID>, now: Instant): String {
    val bucket = now.epochSecond / TOKEN_BUCKET_SECONDS
    val material = feedIds.sorted().joinToString(",") + "|" + bucket
    val digest = MessageDigest.getInstance("SHA-256").digest(material.toByteArray(Charsets.UTF_8))
    return digest.joinToString("") { "%02x".format(it) }.take(TOKEN_CHARS)
}
