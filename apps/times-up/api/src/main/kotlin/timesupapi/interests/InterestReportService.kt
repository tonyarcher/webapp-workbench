package timesupapi.interests

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.feeds.FeedRepo
import java.time.Clock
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
)

data class InterestImportReport(
    val version: Int = INTEREST_REPORT_VERSION,
    val generatedAt: Long,
    val rows: List<InterestReportRow>,
)

/** R26 portable, text-only report of accepted interests and source profiles. */
@Service
class InterestReportService(
    private val interests: InterestRepo,
    private val sources: SourceRepo,
    private val feeds: FeedRepo,
    private val approval: ApprovalService,
) {
    internal var clock: Clock = Clock.systemUTC()

    fun report(userId: UUID): InterestImportReport {
        val sourceByKey = sources.findByUserId(userId).associateBy { it.key }
        val feedUrls = feeds.findAllById(sourceByKey.values.mapNotNull { it.feedId }).associate { it.id to it.xmlUrl }
        val rows = interests.findByUserIdOrderByWeightDesc(userId)
            .sortedWith(compareByDescending<InterestEntity> { it.weight }.thenBy { it.kind }.thenBy { it.key })
            .map { interest ->
                val source = sourceByKey[interest.key].takeIf { interest.kind == InterestKind.SOURCE.name }
                InterestReportRow(
                    kind = interest.kind,
                    label = interest.label,
                    key = interest.key,
                    decision = if (interest.enabled) "accepted" else "disabled",
                    reason = interest.origin,
                    weight = interest.weight,
                    host = source?.host,
                    feedUrl = source?.feedId?.let { feedUrls[it] },
                )
            }
        return InterestImportReport(generatedAt = clock.instant().toEpochMilli(), rows = rows)
    }

    fun text(report: InterestImportReport): String = buildString {
        append("version\t").append(report.version).append('\n')
        append("generatedAt\t").append(report.generatedAt).append('\n')
        append("kind\tlabel\tkey\tdecision\treason\tweight\thost\tfeedUrl\n")
        for (row in report.rows) {
            append(InterestReportSupport.cell(row.kind)).append('\t')
            append(InterestReportSupport.cell(row.label)).append('\t')
            append(InterestReportSupport.cell(row.key)).append('\t')
            append(InterestReportSupport.cell(row.decision)).append('\t')
            append(InterestReportSupport.cell(row.reason)).append('\t')
            append(row.weight).append('\t')
            append(InterestReportSupport.cell(row.host.orEmpty())).append('\t')
            append(InterestReportSupport.cell(row.feedUrl.orEmpty())).append('\n')
        }
    }

    @Transactional
    fun import(userId: UUID, report: InterestImportReport): Int {
        val rows = InterestReportSupport.validate(report.version, report.rows)
        var imported = 0
        for (row in rows) {
            val interest = prepareInterest(userId, row)
            if (row.kind == InterestKind.SOURCE.name) interest.feedId = importSource(userId, interest, row)
            interests.save(interest)
            imported++
        }
        return imported
    }

    private fun prepareInterest(userId: UUID, row: InterestReportRow): InterestEntity {
        val existing = interests.findByUserIdAndKindAndKey(userId, row.kind, row.key)
        val interest = existing ?: InterestEntity(
            userId = userId,
            kind = row.kind,
            label = row.label,
            key = row.key,
            origin = row.reason.ifBlank { "report" },
            createdAt = clock.instant(),
        )
        interest.label = row.label
        interest.weight = row.weight.coerceIn(MIN_WEIGHT, MAX_WEIGHT)
        interest.enabled = row.decision == "accepted"
        return interest
    }

    private fun importSource(userId: UUID, interest: InterestEntity, row: InterestReportRow): UUID? {
        val existing = sources.findByUserIdAndKey(userId, interest.key)
        val source = existing ?: SourceEntity(
            userId = userId,
            label = interest.label,
            key = interest.key,
            createdAt = clock.instant(),
        )
        source.label = interest.label
        source.host = row.host ?: source.host
        source.resolved = source.host != null
        source.validated = source.feedId != null
        val saved = sources.save(source)
        val feedId = resolveFeedId(userId, saved, row.feedUrl)
        if (feedId != saved.feedId) {
            saved.feedId = feedId
            saved.validated = feedId != null
            sources.save(saved)
        }
        return feedId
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
