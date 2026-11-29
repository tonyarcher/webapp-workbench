package timesupapi.interests

import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.Optional
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

@ExtendWith(MockitoExtension::class)
class ImportBatchServiceTest {
    @Mock
    lateinit var repo: ImportBatchRepo

    @Mock
    lateinit var sources: SourceBatchRepo

    private val userId = UUID.randomUUID()
    private val batchId = UUID.randomUUID()
    private lateinit var service: ImportBatchService

    @BeforeEach
    fun setUp() {
        service = ImportBatchService(repo, sources)
        service.clock = Clock.fixed(Instant.parse("2026-11-28T12:00:00Z"), ZoneOffset.UTC)
    }

    @Test
    fun `status is scoped to the owner`() {
        val row = ImportBatchEntity(id = batchId, userId = userId)
        whenever(repo.findById(batchId)).thenReturn(Optional.of(row))
        assertEquals(row, service.status(userId, batchId))
        assertNull(service.status(UUID.randomUUID(), batchId))
    }

    @Test
    fun `cancel is owner scoped and preserves discovered rows`() {
        val row = ImportBatchEntity(id = batchId, userId = userId, discovered = 4)
        whenever(repo.findById(batchId)).thenReturn(Optional.of(row))
        assertTrue(service.cancel(userId, batchId))
        assertEquals("stopped", row.state)
        assertEquals(4, row.discovered)
        assertFalse(service.cancel(UUID.randomUUID(), batchId))
        verify(repo).save(row)
    }

    @Test
    fun `refresh projects source progress and completes only when pending is zero`() {
        val row = ImportBatchEntity(id = batchId, userId = userId, parsed = 5)
        whenever(repo.findById(batchId)).thenReturn(Optional.of(row))
        whenever(sources.countByBatchIdAndResolvedTrue(batchId)).thenReturn(3)
        whenever(sources.countByBatchIdAndResolvedFalse(batchId)).thenReturn(2)
        whenever(sources.countByBatchIdAndValidatedTrue(batchId)).thenReturn(1)
        whenever(sources.countByBatchIdAndResolvedFalseAndLastCheckedAtIsNotNull(batchId)).thenReturn(1)

        service.refresh(batchId)

        assertEquals(3, row.resolved)
        assertEquals(2, row.pending)
        assertEquals(1, row.discovered)
        assertEquals(1, row.failed)
        assertEquals("running", row.state)
        assertEquals(Instant.parse("2026-11-28T12:00:00Z"), row.updatedAt)

        whenever(sources.countByBatchIdAndResolvedFalse(batchId)).thenReturn(0)
        service.refresh(batchId)
        assertEquals("done", row.state)
        verify(repo, org.mockito.kotlin.times(2)).save(row)
    }
}
