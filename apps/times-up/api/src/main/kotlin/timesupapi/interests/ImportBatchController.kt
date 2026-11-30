package timesupapi.interests

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import java.util.UUID

data class ImportBatchJson(
    val id: String,
    val state: String,
    val parsed: Int,
    val resolved: Int,
    val discovered: Int,
    val failed: Int,
    val pending: Int,
    val createdAt: Long,
    val updatedAt: Long,
)

data class ImportCandidateJson(
    val id: String,
    val label: String,
    val host: String?,
    val feedId: String?,
    val resolved: Boolean,
    val validated: Boolean,
    val confidence: Double,
    val lastCheckedAt: Long?,
    val nextAttemptAt: Long?,
    val skippedAt: Long?,
    val skipReason: String?,
)

/** R22 versioned, per-user import progress and cancellation. */
@RestController
class ImportBatchController(private val user: IdentityUser, private val batches: ImportBatchService) {
    @GetMapping("/interests/import/{batchId}", headers = ["X-Api-Version=1"])
    fun status(@PathVariable batchId: UUID): ImportBatchJson =
        batches.status(user.id, batchId)?.toJson() ?: throw ApiException(HttpStatus.NOT_FOUND, "no such import batch")

    @GetMapping("/interests/import/{batchId}/results", headers = ["X-Api-Version=1"])
    fun results(@PathVariable batchId: UUID): List<ImportCandidateJson> =
        batches.results(user.id, batchId)?.map { it.toCandidateJson() }
            ?: throw ApiException(HttpStatus.NOT_FOUND, "no such import batch")

    @PostMapping("/interests/import/{batchId}/cancel", headers = ["X-Api-Version=1"])
    fun cancel(@PathVariable batchId: UUID): Map<String, Boolean> = mapOf("ok" to batches.cancel(user.id, batchId))
}

private fun ImportBatchEntity.toJson() = ImportBatchJson(
    id = id.toString(),
    state = state,
    parsed = parsed,
    resolved = resolved,
    discovered = discovered,
    failed = failed,
    pending = pending,
    createdAt = createdAt.toEpochMilli(),
    updatedAt = updatedAt.toEpochMilli(),
)

private fun SourceEntity.toCandidateJson() = ImportCandidateJson(
    id = id.toString(),
    label = label,
    host = host,
    feedId = feedId?.toString(),
    resolved = resolved,
    validated = validated,
    confidence = confidence,
    lastCheckedAt = lastCheckedAt?.toEpochMilli(),
    nextAttemptAt = nextAttemptAt?.toEpochMilli(),
    skippedAt = skippedAt?.toEpochMilli(),
    skipReason = skipReason,
)
