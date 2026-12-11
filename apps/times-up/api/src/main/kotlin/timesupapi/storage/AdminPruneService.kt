package timesupapi.storage

import org.springframework.data.domain.PageRequest
import org.springframework.stereotype.Service
import timesupapi.articles.ArticleRepo
import timesupapi.policy.AuditService
import java.time.Duration
import java.time.Instant
import java.util.UUID

private const val PREVIEW_MAX = 1_000

/**
 * Operator tier prune actions over the existing bounded services (cold
 * bodies and excerpts). Every apply writes one audit line (action, count
 * — never article payloads). Previews never mutate. Usage/retention/orphan
 * housekeeping lives in AdminPruneHousekeepingService.
 */
@Service
class AdminPruneService(
    private val config: BodyObjectStoreConfig,
    private val bodies: ArticleBodyRepo,
    private val articles: ArticleRepo,
    private val purge: BodyPurgeService,
    private val bodyOffload: BodyOffloadService,
    private val excerptOffload: ExcerptOffloadService,
    private val audit: AuditService,
) {
    fun previewBodies(): PrunePreviewJson {
        val cutoff = Instant.now().minus(Duration.ofDays(config.purgeAfterDays.toLong().coerceAtLeast(1)))
        val rows = bodies.purgeCandidates(cutoff, PageRequest.of(0, PREVIEW_MAX))
        return PrunePreviewJson("bodies", rows.size.toLong(), truncated = rows.size >= PREVIEW_MAX)
    }

    fun applyBodies(userId: UUID): PruneApplyJson {
        val purged = purge.purgeOld()
        audit.record(userId, "admin.prune.bodies", "purged=" + purged)
        return PruneApplyJson("bodies", purged.toLong())
    }

    fun previewOffload(): PrunePreviewJson {
        val rows = bodies.offloadCandidates(bodyOffload.cutoff(), PageRequest.of(0, PREVIEW_MAX))
        val bytes = rows.sumOf { it.contentHtml?.length?.toLong() ?: 0L }
        return PrunePreviewJson("offload", rows.size.toLong(), estBytes = bytes, truncated = rows.size >= PREVIEW_MAX)
    }

    fun applyOffload(userId: UUID): PruneApplyJson {
        val moved = bodyOffload.runBatch()
        audit.record(userId, "admin.prune.offload", "moved=" + moved)
        return PruneApplyJson("offload", moved.toLong())
    }

    fun previewExcerpts(): PrunePreviewJson {
        val rows = articles.excerptOffloadCandidates(
            config.excerptCutoff(Instant.now()),
            PageRequest.of(0, PREVIEW_MAX),
        )
        val bytes = rows.sumOf { it.excerpt.length.toLong() }
        return PrunePreviewJson("excerpts", rows.size.toLong(), estBytes = bytes, truncated = rows.size >= PREVIEW_MAX)
    }

    fun applyExcerpts(userId: UUID): PruneApplyJson {
        val moved = excerptOffload.runBatch()
        audit.record(userId, "admin.prune.excerpts", "moved=" + moved)
        return PruneApplyJson("excerpts", moved.toLong())
    }
}
