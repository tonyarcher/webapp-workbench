package timesupapi.interests

import java.time.Instant
import java.util.UUID

private const val MIN_WEIGHT = 0.01
private const val MAX_WEIGHT = 10.0

/** Protects local interest edits and source dispositions from older portable reports. */
internal object InterestReportConflicts {
    fun forRow(
        userId: UUID,
        row: InterestReportRow,
        existing: InterestEntity?,
        sources: SourceRepo,
    ): InterestImportConflict? = forInterest(existing, row) ?: forSource(userId, row, sources)

    private fun forInterest(existing: InterestEntity?, row: InterestReportRow): InterestImportConflict? {
        if (existing == null || !localFieldsDiffer(existing, row)) return null
        val manual = existing.editedAt != null
        val localHitAt = existing.lastHitAt
        val feedback = localHitAt != null &&
            (row.lastHitAt == null || localHitAt.isAfter(Instant.ofEpochMilli(row.lastHitAt)))
        if (!manual && !feedback) return null
        val reason = if (manual) "local edits" else "local feedback"
        return InterestImportConflict(row.kind, row.key, existing.label, reason)
    }

    private fun forSource(userId: UUID, row: InterestReportRow, sources: SourceRepo): InterestImportConflict? {
        if (row.kind != InterestKind.SOURCE.name) return null
        val existing = sources.findByUserIdAndKey(userId, row.key) ?: return null
        if (existing.skippedAt?.toEpochMilli() == row.skippedAt) return null
        val localSkippedAt = existing.skippedAt
        val reportSkippedAt = row.skippedAt?.let(Instant::ofEpochMilli)
        val newerLocalSkip = localSkippedAt != null &&
            (reportSkippedAt == null || localSkippedAt.isAfter(reportSkippedAt))
        val localApproval = localSkippedAt == null && existing.feedId != null && reportSkippedAt != null
        if (!newerLocalSkip && !localApproval) return null
        return InterestImportConflict(row.kind, row.key, existing.label, "local source disposition")
    }

    private fun localFieldsDiffer(existing: InterestEntity, row: InterestReportRow): Boolean =
        existing.label != row.label ||
            existing.weight != row.weight.coerceIn(MIN_WEIGHT, MAX_WEIGHT) ||
            existing.enabled != (row.decision == "accepted") ||
            existing.editedAt?.toEpochMilli() != row.editedAt ||
            existing.lastHitAt?.toEpochMilli() != row.lastHitAt
}
