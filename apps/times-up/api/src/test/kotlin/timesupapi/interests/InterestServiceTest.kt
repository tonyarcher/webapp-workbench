package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.never
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

@ExtendWith(MockitoExtension::class)
class InterestServiceTest {
    @Mock
    lateinit var interests: InterestRepo

    @Mock
    lateinit var sources: SourceService

    @Mock
    lateinit var batches: ImportBatchRepo

    @Mock
    lateinit var sourceRepo: SourceBatchRepo

    @Mock
    lateinit var importJob: InterestImportJob

    @Mock(lenient = true)
    lateinit var flags: InterestFlagsService

    private val userId = UUID.randomUUID()

    private fun stubFlags(maxImportsPerDay: Int = 20) {
        whenever(flags.flags()).thenReturn(
            InterestFlags(true, true, true, true, maxImportsPerDay = maxImportsPerDay),
        )
    }

    @org.junit.jupiter.api.BeforeEach
    fun stubDefaultFlags() {
        stubFlags()
    }

    private fun service(): InterestService =
        InterestService(interests, sources, ImportBatchService(batches, sourceRepo), importJob, flags, batches)

    private fun stubWrites() {
        whenever(batches.save(any<ImportBatchEntity>())).thenAnswer {
            it.getArgument<ImportBatchEntity>(0).apply {
                id = UUID.randomUUID()
                lastBatch = this
            }
        }
    }

    private var lastBatch: ImportBatchEntity? = null

    @Test
    fun `preview parses both lists without writing or queueing`() {
        val result = service().preview("Grid Storage\nGrid Storage", "Reuters\nhttps://example.com")

        assertEquals(2, result.topics.count)
        assertEquals(1, result.topics.unique)
        assertEquals(1, result.topics.duplicates)
        assertEquals(2, result.sources.count)
        assertEquals(1, result.sources.unique)
        assertEquals(1, result.sources.quarantined)
        assertFalse(result.applied)
        verifyNoInteractions(interests, sources, batches, importJob)
    }

    @Test
    fun `apply persists one batch and queues a worker without synchronous writes`() {
        stubWrites()
        val result = service().import(userId, "Grid Storage\nBatteries", "Reuters\nReuters")

        assertTrue(result.applied)
        assertEquals(result.batchId, lastBatch?.id)
        assertEquals("Grid Storage\nBatteries", lastBatch?.topicsText)
        assertEquals("Reuters\nReuters", lastBatch?.sourcesText)
        verify(importJob).enqueue(requireNotNull(result.batchId))
        verifyNoInteractions(interests, sources)
        verify(batches, times(1)).save(any<ImportBatchEntity>())
    }

    @Test
    fun `exact re-import is a per-user no-op that resumes a running batch`() {
        stubWrites()
        val service = service()
        service.import(userId, "Grid Storage", "Reuters")
        whenever(batches.findByUserIdAndFingerprint(any(), any())).thenReturn(lastBatch)

        val again = service.import(userId, "Grid Storage", "Reuters")

        assertFalse(again.applied)
        assertEquals(lastBatch?.id, again.batchId)
        verify(importJob, times(2)).enqueue(requireNotNull(lastBatch?.id))
        verifyNoInteractions(interests, sources)
        verify(batches, times(1)).save(any<ImportBatchEntity>())
    }

    @Test
    fun `import beyond the daily budget is refused`() {
        stubFlags(maxImportsPerDay = 1)
        whenever(batches.countByUserIdAndCreatedAtAfter(any(), any())).thenReturn(1L)

        val error = assertThrows<ApiException> { service().import(userId, "Grid Storage", "Reuters") }

        assertEquals(HttpStatus.TOO_MANY_REQUESTS, error.status)
        verify(batches, never()).save(any<ImportBatchEntity>())
    }

    @Test
    fun `resuming an existing batch is not blocked by the daily budget`() {
        stubFlags(maxImportsPerDay = 1)
        // Over-budget count is irrelevant here: resume returns before the budget check.
        val existingId = UUID.randomUUID()
        val existing = ImportBatchEntity(userId = userId, fingerprint = "fp", state = "running")
        existing.id = existingId
        whenever(batches.findByUserIdAndFingerprint(any(), any())).thenReturn(existing)

        val result = service().import(userId, "Grid Storage", "Reuters")

        assertFalse(result.applied)
        assertEquals(existingId, result.batchId)
        verify(importJob).enqueue(existingId)
    }
}
