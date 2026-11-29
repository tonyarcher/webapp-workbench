package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import java.util.Optional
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

    private val userId = UUID.randomUUID()

    private fun service(): InterestService =
        InterestService(interests, sources, ImportBatchService(batches, sourceRepo))

    private fun stubWrites() {
        whenever(interests.save(any<InterestEntity>())).thenAnswer { it.getArgument<InterestEntity>(0) }
        whenever(sources.importSources(any(), any(), any())).thenReturn(emptyList())
        whenever(batches.save(any<ImportBatchEntity>())).thenAnswer {
            it.getArgument<ImportBatchEntity>(0).apply {
                id = UUID.randomUUID()
                lastBatch = this
            }
        }
        whenever(batches.findById(any())).thenAnswer { inv ->
            Optional.of(lastBatch ?: ImportBatchEntity(id = inv.getArgument(0), userId = userId))
        }
    }

    private var lastBatch: ImportBatchEntity? = null

    @Test
    fun `preview parses both lists without writing`() {
        val result = service().preview("Grid Storage\nGrid Storage", "Reuters\nhttps://example.com")

        assertEquals(2, result.topics.count)
        assertEquals(1, result.topics.unique)
        assertEquals(1, result.topics.duplicates)
        assertEquals(2, result.sources.count)
        assertEquals(1, result.sources.unique)
        assertEquals(1, result.sources.quarantined)
        assertFalse(result.applied)
        verifyNoInteractions(interests, sources, batches)
    }

    @Test
    fun `apply writes one batch and parsed labels`() {
        stubWrites()
        val result = service().import(userId, "Grid Storage\nBatteries", "Reuters\nReuters")

        assertTrue(result.applied)
        assertEquals(result.batchId, lastBatch?.id)
        val rows = argumentCaptor<InterestEntity>()
        verify(interests, times(3)).save(rows.capture())
        assertTrue(rows.allValues.any { it.kind == InterestKind.SOURCE.name && it.label == "Reuters" })
        val labels = argumentCaptor<List<ParsedLabel>>()
        verify(sources).importSources(any(), labels.capture(), any())
        assertEquals(1, labels.firstValue.size)
        assertEquals(2, labels.firstValue.single().count)
        verify(batches, times(2)).save(any<ImportBatchEntity>())
    }

    @Test
    fun `exact re-import is a per-user no-op`() {
        stubWrites()
        val service = service()
        service.import(userId, "Grid Storage", "Reuters")
        whenever(batches.findByUserIdAndFingerprint(any(), any())).thenReturn(lastBatch)

        val again = service.import(userId, "Grid Storage", "Reuters")

        assertFalse(again.applied)
        assertEquals(lastBatch?.id, again.batchId)
        verify(interests, times(2)).save(any<InterestEntity>())
        verify(sources, times(1)).importSources(any(), any(), any())
        verify(batches, times(2)).save(any<ImportBatchEntity>())
    }
}
