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
    fun `cancel delegates`() {
        whenever(user.id).thenReturn(userId)
        whenever(batches.cancel(userId, batchId)).thenReturn(true)
        assertEquals(true, ImportBatchController(user, batches).cancel(batchId)["ok"])
    }
}
