package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import java.util.UUID
import kotlin.test.assertEquals

class ImportBatchControllerTest {
    private val user: IdentityUser = mock()
    private val batches: ImportBatchService = mock()
    private val userId = UUID.randomUUID()
    private val batchId = UUID.randomUUID()

    @Test
    fun `status projects the batch`() {
        whenever(user.id).thenReturn(userId)
        whenever(batches.status(userId, batchId)).thenReturn(
            ImportBatchEntity(id = batchId, userId = userId, state = "running", parsed = 5, resolved = 2, pending = 3),
        )
        val result = ImportBatchController(user, batches).status(batchId)
        assertEquals("running", result.state)
        assertEquals(5, result.parsed)
        assertEquals(2, result.resolved)
        assertEquals(3, result.pending)
    }

    @Test
    fun `missing or foreign batch is not found`() {
        whenever(user.id).thenReturn(userId)
        whenever(batches.status(userId, batchId)).thenReturn(null)
        assertThrows<ApiException> { ImportBatchController(user, batches).status(batchId) }
    }

    @Test
    fun `partial results project candidate state and due time`() {
        val candidateId = UUID.randomUUID()
        val due = java.time.Instant.parse("2026-11-28T12:05:00Z")
        whenever(user.id).thenReturn(userId)
        val feedId = UUID.randomUUID()
        whenever(batches.results(userId, batchId)).thenReturn(candidateResults(candidateId, feedId, due))

        val results = ImportBatchController(user, batches).results(batchId)
        val result = results.first()

        assertEquals(candidateId.toString(), result.id)
        assertEquals("Reuters", result.label)
        assertEquals("reuters.com", result.host)
        assertEquals(due.toEpochMilli(), result.nextAttemptAt)
        assertEquals(false, result.resolved)
        assertEquals(feedId.toString(), results[1].feedId)
        assertEquals(due.toEpochMilli(), results[1].lastCheckedAt)
        assertEquals(due.toEpochMilli(), results[1].skippedAt)
        assertEquals("not relevant", results[1].skipReason)
    }

    @Test
    fun `foreign partial results are not found`() {
        whenever(user.id).thenReturn(userId)
        whenever(batches.results(userId, batchId)).thenReturn(null)
        assertThrows<ApiException> { ImportBatchController(user, batches).results(batchId) }
    }

    @Test
    fun `cancel delegates`() {
        whenever(user.id).thenReturn(userId)
        whenever(batches.cancel(userId, batchId)).thenReturn(true)
        assertEquals(true, ImportBatchController(user, batches).cancel(batchId)["ok"])
    }

    private fun candidateResults(candidateId: UUID, feedId: UUID, due: java.time.Instant): List<SourceEntity> = listOf(
        SourceEntity(
            id = candidateId,
            userId = userId,
            label = "Reuters",
            key = "reuters",
            host = "reuters.com",
            nextAttemptAt = due,
        ),
        SourceEntity(
            id = UUID.randomUUID(),
            userId = userId,
            label = "Skipped",
            key = "skipped",
            feedId = feedId,
            lastCheckedAt = due,
            skippedAt = due,
            skipReason = "not relevant",
        ),
    )
}
