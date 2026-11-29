package timesupapi.interests

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Instant
import java.util.UUID

private const val UPDATE_FACTOR = 0.5
private const val MAX_WEIGHT = 10.0

@Service
class InterestImportProcessor(
    private val interests: InterestRepo,
    private val sources: SourceService,
    private val batches: ImportBatchService,
) {
    @Transactional
    fun apply(
        userId: UUID,
        batchId: UUID,
        topics: List<ParsedLabel>,
        sourceLabels: List<ParsedLabel>,
        topicOffset: Int,
        sourceOffset: Int,
    ) {
        val now = Instant.now()
        topics.forEachIndexed { index, label ->
            upsert(userId, InterestKind.TOPIC.name, label, topicOffset + index, now)
        }
        sourceLabels.forEachIndexed { index, label ->
            upsert(userId, InterestKind.SOURCE.name, label, sourceOffset + index, now)
        }
        if (sourceLabels.isNotEmpty()) sources.importSources(userId, sourceLabels, batchId)
        batches.advance(batchId, topicOffset + topics.size, sourceOffset + sourceLabels.size)
    }

    private fun upsert(userId: UUID, kind: String, label: ParsedLabel, position: Int, now: Instant) {
        val existing = interests.findByUserIdAndKindAndKey(userId, kind, label.key)
        val weight = initialImportWeight(position, label.count)
        if (existing == null) {
            interests.save(
                InterestEntity(
                    userId = userId,
                    kind = kind,
                    label = label.display,
                    key = label.key,
                    weight = weight,
                    origin = "import",
                    createdAt = now,
                ),
            )
        } else {
            existing.weight = (existing.weight + weight * UPDATE_FACTOR).coerceAtMost(MAX_WEIGHT)
            existing.label = label.display
            interests.save(existing)
        }
    }
}
