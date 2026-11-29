package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.util.UUID
import kotlin.test.assertEquals

@ExtendWith(MockitoExtension::class)
class InterestImportProcessorTest {
    @Mock
    lateinit var interests: InterestRepo

    @Mock
    lateinit var sources: SourceService

    @Mock
    lateinit var batches: ImportBatchService

    private val userId = UUID.randomUUID()
    private val batchId = UUID.randomUUID()
    private fun processor(): InterestImportProcessor = InterestImportProcessor(interests, sources, batches)

    @Test
    fun `chunk writes interests sources and advances offsets`() {
        whenever(interests.save(any<InterestEntity>())).thenAnswer { it.getArgument(0) }
        val topics = listOf(ParsedLabel("Energy", "energy", 1), ParsedLabel("Grid", "grid", 1))
        val sourceLabels = listOf(ParsedLabel("Reuters", "reuters", 2))

        processor().apply(userId, batchId, topics, sourceLabels, 100, 20)

        verify(interests, times(3)).save(any<InterestEntity>())
        verify(sources).importSources(userId, sourceLabels, batchId)
        verify(batches).advance(batchId, 102, 21)
    }

    @Test
    fun `existing interests keep identity and receive bounded weight`() {
        val existing = InterestEntity(userId = userId, kind = "TOPIC", label = "Old", key = "energy", weight = 9.9)
        whenever(interests.findByUserIdAndKindAndKey(userId, "TOPIC", "energy")).thenReturn(existing)
        whenever(interests.save(any<InterestEntity>())).thenAnswer { it.getArgument(0) }

        processor().apply(userId, batchId, listOf(ParsedLabel("Energy", "energy", 1)), emptyList(), 0, 0)

        assertEquals("Energy", existing.label)
        assertEquals(10.0, existing.weight)
        verify(interests).save(eq(existing))
    }
}
