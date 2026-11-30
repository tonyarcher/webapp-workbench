package timesupapi.interests

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.feeds.FeedRepo
import java.time.Clock
import java.time.Instant
import java.util.UUID

private const val MIN_WEIGHT = 0.01
private const val MAX_WEIGHT = 10.0
private const val APPROVAL_CONFIRM = "approve"

data class InterestReportRow(
    val kind: String,
    val label: String,
    val key: String,
    val decision: String,
    val reason: String,
    val weight: Double,
    val host: String? = null,
    val feedUrl: String? = null,
    val editedAt: Long? = null,
    val lastHitAt: Long? = null,
    val skippedAt: Long? = null,
    val skipReason: String? = null,
)

data class InterestImportReport(
    val version: Int = INTEREST_REPORT_VERSION,
    val generatedAt: Long,
    val rows: List<InterestReportRow>,
)

data class InterestImportConflict(val kind: String, val key: String, val label: String, val reason: String)
data class InterestReportImportResult(val imported: Int, val conflicts: List<InterestImportConflict>)

/** R16/R26 portable report of interests, source dispositions, feedback state, and manual edits. */
@Service
class InterestReportService(
    private val interests: InterestRepo,
    private val sources: SourceRepo,
    private val feeds: FeedRepo,
    private val approval: ApprovalService,
) {
    internal var clock: Clock = Clock.systemUTC()

    fun report(userId: UUID): InterestImportReport = InterestReportRows.report(userId, interests, sources, feeds, clock)

    fun text(report: InterestImportReport): String = buildString {
        append("version\t").append(report.version).append('\n')
        append("generatedAt\t").append(report.generatedAt).append('\n')
        append(INTEREST_REPORT_HEADER).append('\n')
        for (row in report.rows) append(InterestReportSupport.rowText(row)).append('\n')
    }

    @Transactional
    fun import(
        userId: UUID,
        report: InterestImportReport,
        overwriteConflicts: Boolean = false,
    ): InterestReportImportResult {
        val rows = InterestReportSupport.validate(report.version, report.rows)
        val conflicts = mutableListOf<InterestImportConflict>()
        var imported = 0
        for (row in rows) {
            if (importRow(userId, row, overwriteConflicts, conflicts)) imported++
        }
        return InterestReportImportResult(imported, conflicts)
    }

    private fun importRow(
        userId: UUID,
        row: InterestReportRow,
        overwriteConflicts: Boolean,
        conflicts: MutableList<InterestImportConflict>,
    ): Boolean {
        val existing = interests.findByUserIdAndKindAndKey(userId, row.kind, row.key)
        val conflict = InterestReportConflicts.forRow(userId, row, existing, sources)
        if (conflict != null && !overwriteConflicts) {
            conflicts.add(conflict)
            return false
        }
        if (row.kind != InterestKind.SOURCE.name) {
            interests.save(prepareInterest(userId, existing, row, overwriteConflicts))
            return true
        }
        val feedId = importSource(userId, row, overwriteConflicts)
        if (row.decision == "pending" || row.decision == "skipped") return true
        val interest = prepareInterest(userId, existing, row, overwriteConflicts)
        interest.feedId = feedId
        interests.save(interest)
        return true
    }

    private fun prepareInterest(
        userId: UUID,
        existing: InterestEntity?,
        row: InterestReportRow,
        overwriteConflicts: Boolean,
    ): InterestEntity {
        val interest = existing ?: InterestEntity(
            userId = userId,
            kind = row.kind,
            label = row.label,
            key = row.key,
            origin = row.reason.ifBlank { "report" },
            createdAt = clock.instant(),
        )
        interest.label = row.label
        interest.key = row.key
        interest.origin = row.reason.ifBlank { "report" }
        interest.weight = row.weight.coerceIn(MIN_WEIGHT, MAX_WEIGHT)
        interest.enabled = row.decision == "accepted"
        interest.editedAt =
            row.editedAt?.let(Instant::ofEpochMilli) ?: existing?.editedAt?.takeUnless { overwriteConflicts }
        interest.lastHitAt =
            row.lastHitAt?.let(Instant::ofEpochMilli) ?: existing?.lastHitAt?.takeUnless { overwriteConflicts }
        return interest
    }

    private fun importSource(userId: UUID, row: InterestReportRow, overwriteConflicts: Boolean): UUID? {
        val saved = saveSource(userId, row, overwriteConflicts)
        val feedId = resolveFeedId(userId, saved, row.feedUrl)
        if (feedId != saved.feedId) {
            saved.feedId = feedId
            saved.validated = feedId != null
            sources.save(saved)
        }
        return feedId
    }

    private fun saveSource(userId: UUID, row: InterestReportRow, overwriteConflicts: Boolean): SourceEntity {
        val existing = sources.findByUserIdAndKey(userId, row.key)
        val source = existing ?: SourceEntity(
            userId = userId,
            label = row.label,
            key = row.key,
            createdAt = clock.instant(),
        )
        source.label = row.label
        source.key = row.key
        source.host = row.host ?: source.host
        source.resolved = source.host != null
        source.validated = source.feedId != null
        if (row.skippedAt != null || overwriteConflicts) {
            source.skippedAt = row.skippedAt?.let(Instant::ofEpochMilli)
            source.skipReason = row.skipReason
        }
        return sources.save(source)
    }

    private fun resolveFeedId(userId: UUID, source: SourceEntity, feedUrl: String?): UUID? {
        if (feedUrl == null) return source.feedId
        val existingId = feeds.findByXmlUrl(feedUrl)?.id
        if (existingId != null && existingId == source.feedId) return existingId
        val sourceId = requireNotNull(source.id)
        val result = approval.approve(userId, sourceId, feedUrl, source.label, APPROVAL_CONFIRM)
        return UUID.fromString(result.feedId)
    }
}
