package timesupapi.interests

import org.springframework.stereotype.Service
import timesupapi.jobs.JobStatusRepo
import timesupapi.silo.SiloInterestPublisher
import java.time.Duration
import java.time.Instant
import java.util.UUID

private const val FINGERPRINT_PREFIX_CHARS = 12
private const val RESOLUTION_JOB_ID = "resolution"
private const val RECENT_BATCH_LIMIT = 20

/**
 * Q7 read projections: batch rows, resolver queue counts (never labels),
 * promotion-lane cache plus last Silo publish outcome, and R18 budget
 * read-back. Split from AdminInterestOpsService to stay under the
 * TooManyFunctions floor; all reads are counts/status only.
 */
@Service
class AdminInterestOpsProjections(
    private val batches: ImportBatchRepo,
    private val sources: SourceRepo,
    private val cache: ResolutionCacheRepo,
    private val jobRows: JobStatusRepo,
    private val flags: InterestFlagsService,
    private val lane: PromotionLaneService,
    private val resolutionJob: ResolutionJob,
    private val resolution: ResolutionService,
    private val siloPublisher: SiloInterestPublisher? = null,
) {
    fun ops(userId: UUID, now: Instant): AdminInterestOpsJson = AdminInterestOpsJson(
        batches = batches.findByUserIdOrderByCreatedAtDesc(userId).take(RECENT_BATCH_LIMIT).map { it.toOps() },
        resolver = resolverOps(now),
        promotion = promotionOps(userId, now),
        budgets = budgets(userId, now),
    )

    fun promotionOps(userId: UUID, now: Instant, built: LaneResult? = null): PromotionOpsJson {
        val cached = built ?: lane.cached(userId)
        val reasons = cached?.rows.orEmpty().groupingBy { reasonKind(it.reason) }.eachCount()
        val publish = siloPublisher?.lastPublish(userId)
        return PromotionOpsJson(
            enabled = flags.flags().promotionEnabled,
            cachedBuiltAt = cached?.builtAt,
            cacheAgeMs = cached?.let { (now.toEpochMilli() - it.builtAt).coerceAtLeast(0L) },
            rowCount = cached?.rows?.size ?: 0,
            reasonCounts = reasons,
            lastPublishAt = publish?.atEpochMs,
            lastPublishOk = publish?.ok,
            lastPublishError = publish?.error,
        )
    }

    private fun resolverOps(now: Instant): ResolverOpsJson {
        val job = jobRows.findById(RESOLUTION_JOB_ID).orElse(null)
        return ResolverOpsJson(
            enabled = flags.flags().resolutionEnabled,
            paused = job?.paused == true,
            running = resolutionJob.isRunning(),
            pendingSources = sources.countDueUnresolved(now),
            cacheTotal = cache.count(),
            cacheWithHost = cache.countByHostIsNotNull(),
            cacheWithFeeds = cache.countByFeedUrlsIsNotNull(),
            cacheDueRetries = cache.countDueRetries(now),
            lastFinishedAt = job?.lastFinishedAt?.toEpochMilli(),
            lastDurationMs = job?.lastDurationMs,
            lastError = job?.lastError,
            consecutiveFailures = job?.consecutiveFailures ?: 0,
            batchSize = resolutionJob.batchSize,
            minDelayMs = resolution.minDelayMs,
            hourlyLimit = resolution.hourlyLimit,
        )
    }

    private fun budgets(userId: UUID, now: Instant): InterestBudgetsJson {
        val f = flags.flags()
        val startOfDay = now.minus(Duration.ofDays(1))
        return InterestBudgetsJson(
            importEnabled = f.importEnabled,
            resolutionEnabled = f.resolutionEnabled,
            sensorsEnabled = f.sensorsEnabled,
            promotionEnabled = f.promotionEnabled,
            decayEnabled = f.decayEnabled,
            maxImportsPerDay = f.maxImportsPerDay,
            maxImportanceCallsPerDay = f.maxImportanceCallsPerDay,
            importsToday = batches.countByUserIdAndCreatedAtAfter(userId, startOfDay),
        )
    }
}

private fun ImportBatchEntity.toOps(): ImportBatchOpsJson = ImportBatchOpsJson(
    id = requireNotNull(id),
    fingerprintPrefix = fingerprint.take(FINGERPRINT_PREFIX_CHARS),
    state = state,
    parsed = parsed,
    resolved = resolved,
    discovered = discovered,
    failed = failed,
    pending = pending,
    topicOffset = topicOffset,
    sourceOffset = sourceOffset,
    createdAt = createdAt.toEpochMilli(),
    updatedAt = updatedAt.toEpochMilli(),
)

/** Reason prefix before the first colon ("followed source: X" -> "followed source"). */
private fun reasonKind(reason: String): String = reason.substringBefore(':').trim()
