package siloapi.library

import org.springframework.beans.factory.DisposableBean
import org.springframework.data.domain.PageRequest
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import siloapi.articles.ArticleEntity
import siloapi.articles.ArticleRepo
import siloapi.feeds.FeedRepo
import siloapi.interests.SourceRefRepo
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.concurrent.atomic.AtomicLong

/** Rows removed by one prune run. */
data class PruneResult(val articles: Int, val feeds: Int)

/** Token-guarded read model for operators; totals are since process start. */
data class LibraryPruneStats(
    val articlesPruned: Long,
    val feedsPruned: Long,
    val lastRunArticles: Int,
    val lastRunFeeds: Int,
    val lastPrunedAt: Instant?,
    val articleRetentionDays: Long,
    val maxArticles: Long,
    val maxFeeds: Long,
)

/**
 * Bounds Silo's global feed/article library: deletes unreferenced articles
 * older than the retention window, then old feeds left with no articles.
 * Soft source refs are read to protect rows but are never modified, so an
 * unavailable reference stays readable in the user's context.
 */
@Component
class LibraryPruner(
    private val articles: ArticleRepo,
    private val feeds: FeedRepo,
    private val sourceRefs: SourceRefRepo,
) : DisposableBean {
    internal var clock: Clock = Clock.systemUTC()
    internal var retentionDays: Long =
        LibraryPolicy.retentionDays(System.getenv("SILO_ARTICLE_RETENTION_DAYS"))
    internal var pruneEmptyFeeds: Boolean =
        LibraryPolicy.pruneEmptyFeeds(System.getenv("SILO_PRUNE_EMPTY_FEEDS"))

    @Volatile
    private var stopped = false
    private val totalArticles = AtomicLong(0)
    private val totalFeeds = AtomicLong(0)

    @Volatile
    private var lastRun = PruneResult(0, 0)

    @Volatile
    private var lastPrunedAt: Instant? = null

    fun stats(): LibraryPruneStats = LibraryPruneStats(
        articlesPruned = totalArticles.get(),
        feedsPruned = totalFeeds.get(),
        lastRunArticles = lastRun.articles,
        lastRunFeeds = lastRun.feeds,
        lastPrunedAt = lastPrunedAt,
        articleRetentionDays = retentionDays,
        maxArticles = LibraryPolicy.MAX_ARTICLES,
        maxFeeds = LibraryPolicy.MAX_FEEDS,
    )

    @Scheduled(fixedDelayString = "\${SILO_PRUNE_MS:604800000}", initialDelay = 60_000)
    @Transactional
    fun scheduledPrune() {
        if (stopped) return
        prune()
    }

    @Transactional
    fun prune(): PruneResult {
        if (stopped) return PruneResult(0, 0)
        val now = Instant.now(clock)
        val cutoff = now.minus(Duration.ofDays(retentionDays))
        val result = PruneResult(
            articles = pruneArticles(cutoff),
            feeds = if (pruneEmptyFeeds) pruneFeeds(cutoff) else 0,
        )
        record(result, now)
        return result
    }

    private fun pruneArticles(cutoff: Instant): Int {
        val removed = removeArticles(
            candidates = { ids -> nextArticles(cutoff, ids) },
            accept = { it.publishedAt.isBefore(cutoff) },
            maxRemove = Int.MAX_VALUE,
        )
        val excess = (articles.count() - LibraryPolicy.MAX_ARTICLES).coerceAtLeast(0).toInt()
        if (excess == 0) return removed
        val evicted = removeArticles(
            candidates = { ids -> nextArticles(null, ids) },
            accept = { true },
            maxRemove = excess,
        )
        return removed + evicted
    }

    private fun removeArticles(
        candidates: (Set<String>) -> List<ArticleEntity>,
        accept: (ArticleEntity) -> Boolean,
        maxRemove: Int,
    ): Int {
        val protectedIds = mutableSetOf<String>()
        var removed = 0
        while (removed < maxRemove) {
            val batch = candidates(protectedIds)
            if (batch.isEmpty()) return removed
            val accepted = batch.filter(accept)
            if (accepted.isEmpty()) return removed
            val referenced = sourceRefs.findBySourceIdIn(accepted.map { it.id }).map { it.sourceId }.toSet()
            protectedIds.addAll(referenced)
            val removable = accepted.filterNot { it.id in protectedIds }
            if (removable.isEmpty()) continue
            val toDelete = removable.take(maxRemove - removed)
            articles.deleteAll(toDelete)
            articles.flush()
            removed += toDelete.size
            if (toDelete.size < removable.size) return removed
        }
        return removed
    }

    private fun nextArticles(cutoff: Instant?, protectedIds: Set<String>): List<ArticleEntity> {
        val page = PageRequest.of(0, LibraryPolicy.PRUNE_BATCH_SIZE)
        if (cutoff != null) {
            return if (protectedIds.isEmpty()) {
                articles.findByPublishedAtBeforeOrderByPublishedAtAsc(cutoff, page)
            } else {
                articles.findByPublishedAtBeforeAndIdNotInOrderByPublishedAtAsc(cutoff, protectedIds, page)
            }
        }
        return if (protectedIds.isEmpty()) {
            articles.findByOrderByPublishedAtAsc(page)
        } else {
            articles.findByIdNotInOrderByPublishedAtAsc(protectedIds, page)
        }
    }

    private fun pruneFeeds(cutoff: Instant): Int {
        val candidates = feeds.findEmptyAddedBefore(cutoff)
        if (candidates.isEmpty()) return 0
        val ids = candidates.map { it.id.toString() }
        val referenced = sourceRefs.findBySourceIdIn(ids).map { it.sourceId }.toSet()
        val removable = candidates.filterNot { it.id.toString() in referenced }
        if (removable.isEmpty()) return 0
        feeds.deleteAll(removable)
        feeds.flush()
        return removable.size
    }

    private fun record(result: PruneResult, now: Instant) {
        lastRun = result
        lastPrunedAt = now
        totalArticles.addAndGet(result.articles.toLong())
        totalFeeds.addAndGet(result.feeds.toLong())
    }

    override fun destroy() {
        stopped = true
    }
}
