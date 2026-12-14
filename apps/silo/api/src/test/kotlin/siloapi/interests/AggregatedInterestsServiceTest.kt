package siloapi.interests

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.data.domain.Pageable
import java.time.Instant
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class AggregatedInterestsServiceTest {
    private val nodes: InterestNodeRepo = mock()
    private val refs: SourceRefRepo = mock()
    private val service = AggregatedInterestsService(nodes, refs)

    private fun ref(user: UUID, sourceId: String, score: Double?, title: String = "Story"): SourceRefEntity =
        SourceRefEntity(
            userId = user,
            sourceKind = "times-up-article",
            sourceId = sourceId,
            url = "https://example.com/$sourceId",
            title = title,
            publishedAt = Instant.EPOCH,
            score = score,
            reason = "lane",
            interestKey = "ocean",
        )

    @Test
    fun readerCountsBecomeWeights() {
        whenever(nodes.findAggregatedInterests(any<Pageable>())).thenReturn(
            listOf(
                AggregatedInterestCount("hashtag", "ocean", "Oceans", 2),
                AggregatedInterestCount("hashtag", "desert", "Desert", 1),
            ),
        )
        whenever(refs.findAggregatedRefScores(any<Pageable>())).thenReturn(emptyList())
        val agg = service.aggregated()
        assertEquals(2, agg.interests.size)
        assertEquals("ocean", agg.interests[0].key)
        assertEquals(2.0, agg.interests[0].weight)
        assertEquals("Oceans", agg.interests[0].label)
        assertEquals(1.0, agg.interests[1].weight)
        assertEquals(emptyList<String>(), agg.mutedKeys)
    }

    @Test
    fun sourceRefsAggregateScoresAndDedupe() {
        val u1 = UUID.randomUUID()
        val u2 = UUID.randomUUID()
        whenever(nodes.findAggregatedInterests(any<Pageable>())).thenReturn(emptyList())
        whenever(refs.findAggregatedRefScores(any<Pageable>())).thenReturn(
            listOf(
                AggregatedRefScore("times-up-article", "a1", 5.0),
                AggregatedRefScore("times-up-article", "b2", null),
            ),
        )
        whenever(refs.findBySourceIdIn(any<Collection<String>>())).thenReturn(
            listOf(ref(u1, "a1", 2.0, "Low"), ref(u2, "a1", 3.0, "High"), ref(u1, "b2", null)),
        )
        val agg = service.aggregated()
        assertEquals(2, agg.sourceRefs.size)
        assertEquals("a1", agg.sourceRefs[0].sourceId)
        assertEquals(5.0, agg.sourceRefs[0].score)
        assertEquals("High", agg.sourceRefs[0].title)
        assertEquals("b2", agg.sourceRefs[1].sourceId)
        assertNull(agg.sourceRefs[1].score)
    }

    @Test
    fun noRowsYieldsEmptyContext() {
        whenever(nodes.findAggregatedInterests(any<Pageable>())).thenReturn(emptyList())
        whenever(refs.findAggregatedRefScores(any<Pageable>())).thenReturn(emptyList())
        val agg = service.aggregated()
        assertEquals(emptyList<InterestNode>(), agg.interests)
        assertEquals(emptyList<SourceRef>(), agg.sourceRefs)
    }
}
