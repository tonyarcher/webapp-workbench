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

/** R22 versioned, per-user import progress and cancellation. */
@RestController
class ImportBatchController(private val user: IdentityUser, private val batches: ImportBatchService) {
    @GetMapping("/interests/import/{batchId}", headers = ["X-Api-Version=1"])
    fun status(@PathVariable batchId: UUID): ImportBatchJson =
        batches.status(user.id, batchId)?.toJson() ?: throw ApiException(HttpStatus.NOT_FOUND, "no such import batch")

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
