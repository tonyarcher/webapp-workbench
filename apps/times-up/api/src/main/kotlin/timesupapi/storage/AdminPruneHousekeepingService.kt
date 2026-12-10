package timesupapi.storage

import org.springframework.data.domain.PageRequest
import org.springframework.stereotype.Service
import org.springframework.transaction.support.TransactionTemplate
import timesupapi.articles.ArticleMaintenanceRepo
import timesupapi.articles.ArticleRepo
import timesupapi.platform.MAX_ARTICLES_PER_FEED
import timesupapi.policy.AuditService
import timesupapi.usage.UsagePruner
import java.util.UUID

private const val PREVIEW_MAX = 1_000
private const val ORPHAN_DELETE_MAX = 200
private const val RETENTION_FEED_MAX = 500
private const val ORPHAN_SAMPLE = 20

/**
 * Operator housekeeping prune actions: usage-counter prune, per-feed
 * retention sweep, and orphan object deletion. Every apply writes one
 * audit line (counts only). Previews never mutate.
 */
@Service
class AdminPruneHousekeepingService(
    private val config: BodyObjectStoreConfig,
    private val bodies: ArticleBodyRepo,
    private val articles: ArticleRepo,
    private val usagePruner: UsagePruner,
    private val maintenance: ArticleMaintenanceRepo,
    private val objectClient: BodyObjectClient,
    private val audit: AuditService,
    private val transactions: TransactionTemplate,
) {
    fun previewUsage(): PrunePreviewJson = PrunePreviewJson("usage", usagePruner.countStale())

    fun applyUsage(userId: UUID): PruneApplyJson {
        val removed = usagePruner.prune()
        audit.record(userId, "admin.prune.usage", "removed=" + removed)
        return PruneApplyJson("usage", removed.toLong())
    }

    fun previewRetention(): PrunePreviewJson =
        PrunePreviewJson("retention", articles.countOverflowBeyond(MAX_ARTICLES_PER_FEED))

    fun applyRetention(userId: UUID): PruneApplyJson {
        // Same unit as the preview: overflow article rows, not feed count.
        val overflow = articles.countOverflowBeyond(MAX_ARTICLES_PER_FEED)
        val feedIds = articles.feedIdsOverflowing(MAX_ARTICLES_PER_FEED, PageRequest.of(0, RETENTION_FEED_MAX))
        feedIds.forEach { maintenance.pruneFeed(it, MAX_ARTICLES_PER_FEED) }
        audit.record(userId, "admin.prune.retention", "feeds=" + feedIds.size + " overflow=" + overflow)
        return PruneApplyJson("retention", overflow, detail = "feeds=" + feedIds.size)
    }

    fun previewOrphans(): PrunePreviewJson {
        val scan = scanOrphans()
        return PrunePreviewJson(
            action = "orphans",
            candidates = scan.orphans.size.toLong(),
            truncated = scan.scanned >= PREVIEW_MAX || scan.orphans.size >= ORPHAN_SAMPLE,
            sampleKeys = scan.orphans.take(ORPHAN_SAMPLE),
        )
    }

    fun applyOrphans(userId: UUID): PruneApplyJson {
        val victims = scanOrphans().orphans.take(ORPHAN_DELETE_MAX)
        var deleted = 0
        victims.forEach { key ->
            var removed = false
            transactions.executeWithoutResult {
                // Offload puts precede their pointer commit. Hold the same
                // advisory lock offload takes, then recheck both pointer
                // tables: zero references under the lock cannot gain a
                // reference before the delete (the purgeOne pattern).
                bodies.lockStorageKey(key)
                if (bodies.countByStorageKey(key) == 0L && articles.countByExcerptKey(key) == 0L) {
                    objectClient.delete(key)
                    removed = true
                }
            }
            if (removed) deleted++
        }
        audit.record(userId, "admin.prune.orphans", "deleted=" + deleted)
        return PruneApplyJson("orphans", deleted.toLong())
    }

    private data class OrphanScan(val scanned: Int, val orphans: List<String>)

    /** Bounded listing vs DB pointers (no full key dump). */
    private fun scanOrphans(): OrphanScan {
        // A blank prefix would list the whole bucket; never scan unscoped.
        val prefixes = listOf(config.prefix, config.excerptPrefix).map {
            it.trim('/')
        }.filter { it.isNotBlank() }.distinct()
        if (prefixes.isEmpty()) return OrphanScan(0, emptyList())
        val listed = prefixes.flatMap { objectClient.listKeys(it, PREVIEW_MAX) }
        if (listed.isEmpty()) return OrphanScan(0, emptyList())
        val bodyKeys = bodies.findByStorageKeyIn(listed).mapNotNull { it.storageKey }.toSet()
        val excerptKeys = articles.findByExcerptKeyIn(listed).mapNotNull { it.excerptKey }.toSet()
        val known = bodyKeys + excerptKeys
        return OrphanScan(listed.size, listed.filter { it !in known })
    }
}
