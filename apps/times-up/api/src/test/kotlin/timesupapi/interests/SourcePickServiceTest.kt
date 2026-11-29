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
class SourcePickServiceTest {
    @Mock
    lateinit var sources: SourceRepo

    @Mock
    lateinit var interests: InterestRepo

    @Mock
    lateinit var articles: ArticlePickRepo

    private val now = Instant.parse("2026-11-28T12:00:00Z")
    private val userId = UUID.randomUUID()
    private val feedA = UUID.randomUUID()
    private val feedB = UUID.randomUUID()

    @Test
    fun `picks are recent bounded and source-diverse`() {
        stubData()
        val service = SourcePickService(sources, interests, articles)
        service.clock = Clock.fixed(now, ZoneOffset.UTC)

        val picks = service.picks(userId)

        assertEquals(3, picks.size)
        assertEquals(2, picks.count { it.sourceLabel == "A" })
        assertEquals(1, picks.count { it.sourceLabel == "B" })
        assertEquals("Energy one", picks.first().title)
    }

    @Test
    fun `no approved sources returns no picks`() {
        whenever(sources.findByUserId(userId)).thenReturn(emptyList())
        assertTrue(SourcePickService(sources, interests, articles).picks(userId).isEmpty())
    }

    @Test
    fun `sources without feeds and skipped sources produce no picks`() {
        whenever(sources.findByUserId(userId)).thenReturn(
            listOf(
                SourceEntity(userId = userId, label = "Unlinked", key = "unlinked"),
                SourceEntity(
                    userId = userId,
                    label = "A",
                    key = "a",
                    feedId = feedA,
                    skippedAt = now,
                    skipReason = "not relevant",
                ),
            ),
        )

        assertTrue(SourcePickService(sources, interests, articles).picks(userId).isEmpty())
    }

    @Test
    fun `zero limit returns no picks`() {
        stubData()
        assertTrue(SourcePickService(sources, interests, articles).picks(userId, 0).isEmpty())
    }

    @Test
    fun `unknown feed rows and negative limits are skipped`() {
        whenever(sources.findByUserId(userId)).thenReturn(
            listOf(SourceEntity(userId = userId, label = "A", key = "a", feedId = feedA)),
        )
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(emptyList())
        whenever(articles.findRecentByFeedIds(any(), any(), any())).thenReturn(
            listOf(article("unknown", UUID.randomUUID(), "Unknown", 1)),
        )
        val service = SourcePickService(sources, interests, articles)
        assertTrue(service.picks(userId).isEmpty())
        assertTrue(service.picks(userId, -1).isEmpty())
    }

    private fun stubData() {
        whenever(sources.findByUserId(userId)).thenReturn(
            listOf(
                SourceEntity(userId = userId, label = "A", key = "a", feedId = feedA),
                SourceEntity(userId = userId, label = "B", key = "b", feedId = feedB),
            ),
        )
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(
            listOf(InterestEntity(userId = userId, label = "energy", key = "energy")),
        )
        whenever(articles.findRecentByFeedIds(any(), any(), any())).thenReturn(
            listOf(
                article("a1", feedA, "Energy one", 1),
                article("a2", feedA, "Energy two", 2),
                article("a3", feedA, "Energy three", 3),
                article("b1", feedB, "Other", 4),
            ),
        )
    }

    private fun article(id: String, feedId: UUID, title: String, hoursAgo: Long) = ArticleEntity(
        id = id,
        feedId = feedId,
        title = title,
        publishedAt = now.minus(Duration.ofHours(hoursAgo)),
        hot = 100f,
    )
}
