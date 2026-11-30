package timesupapi.interests

import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.never
import org.mockito.kotlin.times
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
    fun `start reuses an existing fingerprint`() {
        val existing = ImportBatchEntity(id = batchId, userId = userId, fingerprint = "f")
        whenever(repo.findByUserIdAndFingerprint(userId, "f")).thenReturn(existing)

        assertEquals(existing, service.start(userId, "f", 3, "topics", "sources"))
        verify(repo, never()).save(any<ImportBatchEntity>())
    }

    @Test
    fun `start persists payload and pending count`() {
        whenever(repo.findByUserIdAndFingerprint(userId, "f")).thenReturn(null)
        whenever(repo.save(any<ImportBatchEntity>())).thenAnswer { it.getArgument(0) }

        val row = service.start(userId, "f", 3, "topics", "sources")

        assertEquals(3, row.parsed)
        assertEquals(3, row.pending)
        assertEquals("topics", row.topicsText)
        assertEquals("sources", row.sourcesText)
        verify(repo).save(row)
    }

    @Test
    fun `missing batch mutations are no-ops`() {
        whenever(repo.findById(batchId)).thenReturn(Optional.empty())

        service.advance(batchId, 1, 2)
        service.progress(batchId, 1, 2, 3, 4)
        service.complete(batchId)
        service.refresh(batchId)
        assertFalse(service.cancel(userId, batchId))
        assertNull(service.status(userId, batchId))
        verify(repo, never()).save(any<ImportBatchEntity>())
    }

    @Test
    fun `offset progress and completion persist with the frozen clock`() {
        val row = ImportBatchEntity(id = batchId, userId = userId)
        whenever(repo.findById(batchId)).thenReturn(Optional.of(row))
        whenever(repo.save(any<ImportBatchEntity>())).thenAnswer { it.getArgument(0) }
        val now = Instant.parse("2026-11-28T12:00:00Z")

        service.advance(batchId, 2, 3)
        service.progress(batchId, 4, 5, 6, 7)
        service.complete(batchId)

        assertEquals(2, row.topicOffset)
        assertEquals(3, row.sourceOffset)
        assertEquals(4, row.resolved)
        assertEquals(5, row.discovered)
        assertEquals(6, row.failed)
        assertEquals(0, row.pending)
        assertEquals("done", row.state)
        assertEquals(now, row.updatedAt)
        verify(repo, times(3)).save(row)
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
    fun `partial results are owner scoped`() {
        val row = ImportBatchEntity(id = batchId, userId = userId)
        val candidate = SourceEntity(id = UUID.randomUUID(), userId = userId, label = "Reuters", key = "reuters")
        whenever(repo.findById(batchId)).thenReturn(Optional.of(row))
        whenever(sources.findByBatchIdAndUserIdOrderByCreatedAtAsc(batchId, userId)).thenReturn(listOf(candidate))

        assertEquals(listOf(candidate), service.results(userId, batchId))
        assertNull(service.results(UUID.randomUUID(), batchId))
        verify(sources).findByBatchIdAndUserIdOrderByCreatedAtAsc(batchId, userId)
    }

    @Test
    fun `refresh never reopens a stopped batch`() {
        val row = ImportBatchEntity(id = batchId, userId = userId, state = "stopped")
        whenever(repo.findById(batchId)).thenReturn(Optional.of(row))
        whenever(sources.countByBatchIdAndResolvedTrue(batchId)).thenReturn(0)
        whenever(sources.countByBatchIdAndResolvedFalse(batchId)).thenReturn(0)
        whenever(sources.countByBatchIdAndValidatedTrue(batchId)).thenReturn(0)
        whenever(sources.countByBatchIdAndResolvedFalseAndLastCheckedAtIsNotNull(batchId)).thenReturn(0)

        service.refresh(batchId)

        assertEquals("stopped", row.state)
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
