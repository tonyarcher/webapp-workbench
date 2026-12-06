package timesupapi.clusters
import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.articles.ArticleListQuery
import java.time.Instant
import java.util.Optional
import java.util.UUID

class PrimerServiceTest {
    private val storyline: StorylineService = mock()
    private val primers: ClusterPrimerRepo = mock()
    private val articles: ArticleListQuery = mock()
    private val service = PrimerService(storyline, primers, articles)
    private val userId = UUID.randomUUID()
    private val mapper = ObjectMapper()

    private fun entry(id: String, at: Long, origin: Boolean = false, newSource: Boolean = false) = StorylineEntryJson(
        articleId = id,
        title = "Title $id",
        feedId = "f1",
        feedTitle = "Feed One",
        publishedAt = at,
        origin = origin,
        newSource = newSource,
        key = true,
    )

    private fun story(timeline: List<StorylineEntryJson>) = StorylineJson(
        cluster = TopicClusterJson("topic:1", "battery grid", 42, 0.5, 1000, 9000),
        totalMembers = 42,
        timeline = timeline,
        standsNow = StandsNowJson(9000, 2, listOf(StorylineRecentJson("a4", "Title a4", null, 9000))),
    )

    private fun fullStory() = story(
        listOf(
            entry("a1", 1000, origin = true),
            entry("a2", 3000),
            entry("a3", 5000, newSource = true),
            entry("a4", 9000),
        ),
    )

    @Test
    fun cacheHitReturnsStoredRowsWithoutExcerptFetch() {
        whenever(storyline.storyline("topic:1", userId)).thenReturn(fullStory())
        val rows = listOf(PrimerRowJson("a1", "Title a1", null, "Feed One", 1000, "Origin", "Cached excerpt"))
        val cached = ClusterPrimerEntity(
            clusterId = "topic:1",
            memberCount = 42,
            lastSeenAt = Instant.ofEpochMilli(9000),
            generatedAt = Instant.ofEpochMilli(5000),
            body = mapper.writeValueAsString(rows),
        )
        whenever(primers.findById("topic:1")).thenReturn(Optional.of(cached))

        val result = service.primer("topic:1", userId)

        assertTrue(result.cached)
        assertEquals(5000L, result.generatedAt)
        assertEquals("Cached excerpt", result.essential.single().excerpt)
        verify(articles, never()).findExcerpts(any())
    }

    @Test
    fun cacheMissBuildsEssentialsWithRolesAndCapsExcerpts() {
        whenever(storyline.storyline("topic:1", userId)).thenReturn(fullStory())
        whenever(primers.findById("topic:1")).thenReturn(Optional.empty())
        whenever(articles.findExcerpts(any())).thenReturn(
            mapOf("a1" to "x ".repeat(400), "a2" to "E2", "a3" to "E3", "a4" to "E4"),
        )
        whenever(primers.save(any<ClusterPrimerEntity>())).thenAnswer { it.arguments[0] }

        val result = service.primer("topic:1", userId)

        assertFalse(result.cached)
        assertEquals(listOf("a1", "a2", "a3", "a4"), result.essential.map { it.articleId })
        assertEquals(listOf("Origin", "Key update", "New source", "Latest"), result.essential.map { it.role })
        assertEquals(500, result.essential[0].excerpt?.length)
        verify(primers).save(any<ClusterPrimerEntity>())
    }

    @Test
    fun clusterGrowthInvalidatesCache() {
        whenever(storyline.storyline("topic:1", userId)).thenReturn(fullStory())
        val stale = ClusterPrimerEntity(
            clusterId = "topic:1",
            memberCount = 40,
            lastSeenAt = Instant.ofEpochMilli(9000),
            generatedAt = Instant.ofEpochMilli(5000),
            body = "[]",
        )
        whenever(primers.findById("topic:1")).thenReturn(Optional.of(stale))
        whenever(articles.findExcerpts(any())).thenReturn(emptyMap())
        whenever(primers.save(any<ClusterPrimerEntity>())).thenAnswer { it.arguments[0] }

        val result = service.primer("topic:1", userId)

        assertFalse(result.cached)
        assertEquals(4, result.essential.size)
    }

    @Test
    fun emptyTimelineBuildsEmptyPrimer() {
        whenever(storyline.storyline("topic:1", userId)).thenReturn(
            StorylineJson(
                cluster = TopicClusterJson("topic:1", "battery grid", 42, 0.5, 1000, 9000),
                totalMembers = 42,
                timeline = emptyList(),
                standsNow = StandsNowJson(9000, 0, emptyList()),
            ),
        )
        whenever(primers.findById("topic:1")).thenReturn(Optional.empty())
        whenever(primers.save(any<ClusterPrimerEntity>())).thenAnswer { it.arguments[0] }

        val result = service.primer("topic:1", userId)

        assertTrue(result.essential.isEmpty())
        assertEquals(0, result.sourceCount)
    }

    @Test
    fun corruptCacheBodyFallsBackToEmptyEssentials() {
        whenever(storyline.storyline("topic:1", userId)).thenReturn(fullStory())
        val cached = ClusterPrimerEntity(
            clusterId = "topic:1",
            memberCount = 42,
            lastSeenAt = Instant.ofEpochMilli(9000),
            generatedAt = Instant.ofEpochMilli(5000),
            body = "{broken",
        )
        whenever(primers.findById("topic:1")).thenReturn(Optional.of(cached))

        val result = service.primer("topic:1", userId)

        assertTrue(result.cached)
        assertTrue(result.essential.isEmpty())
    }
}
