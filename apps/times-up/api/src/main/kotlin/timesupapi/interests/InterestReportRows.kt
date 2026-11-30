package timesupapi.interests

import timesupapi.feeds.FeedRepo
import java.time.Clock
import java.util.UUID

/** Builds portable rows without reading article bodies or exposing user ids. */
internal object InterestReportRows {
    fun report(
        userId: UUID,
        interests: InterestRepo,
        sources: SourceRepo,
        feeds: FeedRepo,
        clock: Clock,
    ): InterestImportReport {
        val sourceRows = sources.findByUserId(userId)
        val sourceByKey = sourceRows.associateBy { it.key }
        val feedUrls = feeds.findAllById(sourceRows.mapNotNull { it.feedId }).associate { it.id to it.xmlUrl }
        val interestRows = interests.findByUserIdOrderByWeightDesc(userId).map { interest ->
            val source = sourceByKey[interest.key].takeIf { interest.kind == InterestKind.SOURCE.name }
            interestRow(interest, source, feedUrls)
        }
        val represented = interestRows.filter { it.kind == InterestKind.SOURCE.name }.mapTo(mutableSetOf()) { it.key }
        val candidates = sourceRows
            .filterNot { it.key in represented }
            .map { candidateRow(it, feedUrls[it.feedId]) }
        val rows = (interestRows + candidates).sortedWith(
            compareByDescending<InterestReportRow> { it.weight }.thenBy { it.kind }.thenBy { it.key },
        )
        return InterestImportReport(generatedAt = clock.instant().toEpochMilli(), rows = rows)
    }

    private fun interestRow(
        interest: InterestEntity,
        source: SourceEntity?,
        feedUrls: Map<UUID?, String>,
    ): InterestReportRow = InterestReportRow(
        kind = interest.kind,
        label = interest.label,
        key = interest.key,
        decision = if (interest.enabled) "accepted" else "disabled",
        reason = interest.origin,
        weight = interest.weight,
        host = source?.host,
        feedUrl = source?.feedId?.let { feedUrls[it] },
        editedAt = interest.editedAt?.toEpochMilli(),
        lastHitAt = interest.lastHitAt?.toEpochMilli(),
        skippedAt = source?.skippedAt?.toEpochMilli(),
        skipReason = source?.skipReason,
    )

    private fun candidateRow(source: SourceEntity, feedUrl: String?): InterestReportRow = InterestReportRow(
        kind = InterestKind.SOURCE.name,
        label = source.label,
        key = source.key,
        decision = if (source.skippedAt != null) "skipped" else "pending",
        reason = "candidate",
        weight = 0.0,
        host = source.host,
        feedUrl = feedUrl,
        skippedAt = source.skippedAt?.toEpochMilli(),
        skipReason = source.skipReason,
    )
}
