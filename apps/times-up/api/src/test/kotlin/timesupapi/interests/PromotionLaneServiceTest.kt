package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticlePickRepo
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

@ExtendWith(MockitoExtension::class)
class PromotionLaneServiceTest {
    @Mock
    lateinit var interests: InterestRepo

    @Mock
    lateinit var matcher: InterestMatcher

    @Mock
    lateinit var sourcePicks: SourcePickService

    @Mock
    lateinit var articles: ArticlePickRepo

    private val now = Instant.parse("2026-11-28T12:00:00Z")
    private val userId = UUID.randomUUID()

    @Test
    fun `lane returns real titles and typed reasons`() {
        stubLane()
        val service = PromotionLaneService(interests, matcher, sourcePicks, articles)
        service.clock = Clock.fixed(now, ZoneOffset.UTC)

        val lane = service.build(userId)

        assertEquals(2, lane.rows.size)
        assertEquals("Source story", lane.rows.first().title)
        assertEquals("followed source: Reuters", lane.rows.first().reason)
        assertEquals("Reuters", lane.rows.first().sourceLabel)
        val energy = lane.rows.first { it.title == "Energy story" }
        assertTrue(energy.reason.startsWith("matched interest"))
        assertEquals("energy", energy.interestKey)
        assertEquals("Energy", energy.interestLabel)
        assertEquals(lane, service.build(userId))
    }

    @Test
    fun `non-positive limit returns empty lane`() {
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(emptyList())
        whenever(
            matcher.matchingArticles(emptySet(), now.minus(Duration.ofDays(7)).toEpochMilli()),
        ).thenReturn(emptyList())
        whenever(sourcePicks.picks(userId, 200)).thenReturn(emptyList())
        whenever(articles.findAllById(any<Iterable<String>>())).thenReturn(emptyList())
        val service = PromotionLaneService(interests, matcher, sourcePicks, articles)
        service.clock = Clock.fixed(now, ZoneOffset.UTC)

        assertTrue(service.build(userId, 0).rows.isEmpty())
    }

    private fun stubLane() {
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(
            listOf(InterestEntity(userId = userId, label = "Energy", key = "energy")),
        )
        whenever(matcher.matchingArticles(setOf("energy"), now.minus(Duration.ofDays(7)).toEpochMilli()))
            .thenReturn(listOf("a1"))
        whenever(sourcePicks.picks(userId, 200)).thenReturn(
            listOf(SourcePick("a2", "Source story", "Reuters", 1.0, now.toEpochMilli())),
        )
        whenever(articles.findAllById(any<Iterable<String>>())).thenReturn(
            listOf(
                article("a1", "Energy story", 1),
                article("a2", "Source story", 2),
            ),
        )
    }

    private fun article(id: String, title: String, hoursAgo: Long) = ArticleEntity(
        id = id,
        feedId = UUID.randomUUID(),
        title = title,
        publishedAt = now.minus(Duration.ofHours(hoursAgo)),
        hot = 100f,
    )
}
