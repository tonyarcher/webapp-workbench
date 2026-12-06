package timesupapi.clusters
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.platform.ApiException
import java.time.Instant
import java.util.Optional
import java.util.UUID
import kotlin.test.Test

class StorylineServiceTest {
    private val clusters: TopicClusterRepo = mock()
    private val members: TopicClusterMemberRepo = mock()
    private val subscriptions: SubscriptionRepo = mock()
    private val aliases: TopicClusterAliasRepo = mock()
    private val feeds: FeedRepo = mock()
    private val service = StorylineService(clusters, members, subscriptions, aliases, feeds)
    private val userId = UUID.randomUUID()
    private val feed1 = UUID.randomUUID()
    private val feed2 = UUID.randomUUID()

    private fun cluster() = TopicClusterEntity(
        id = "topic:1",
        label = "battery grid",
        memberCount = 42,
        growthRate = 0.5,
        firstSeen = Instant.parse("2026-12-01T10:00:00Z"),
        lastSeen = Instant.parse("2026-12-02T10:00:00Z"),
    )

    private fun row(
        id: String,
        feedId: UUID,
        at: String,
        hot: Float,
        summary: String? = "S-$id",
        excerpt: String? = null,
    ): TopicClusterMemberRepo.StorylineRow {
        val r: TopicClusterMemberRepo.StorylineRow = mock()
        whenever(r.id).thenReturn(id)
        whenever(r.title).thenReturn("Title $id")
        whenever(r.feedId).thenReturn(feedId)
        whenever(r.link).thenReturn("https://x/$id")
        whenever(r.summary).thenReturn(summary)
        whenever(r.excerpt).thenReturn(excerpt)
        whenever(r.hot).thenReturn(hot)
        whenever(r.publishedAt).thenReturn(Instant.parse(at))
        return r
    }

    private fun stubClusterAndFeeds() {
        whenever(aliases.findById(any<String>())).thenReturn(Optional.empty())
        whenever(clusters.findById("topic:1")).thenReturn(Optional.of(cluster()))
        whenever(subscriptions.findFeedIdsByUserId(userId)).thenReturn(listOf(feed1, feed2))
        whenever(feeds.findAllById(any<Iterable<UUID>>())).thenReturn(
            listOf(
                FeedEntity(id = feed1, xmlUrl = "https://f1.example/rss", title = "Feed One"),
                FeedEntity(id = feed2, xmlUrl = "https://f2.example/rss", title = "Feed Two"),
            ),
        )
    }

    @Test
    fun keyUpdatesAreOriginNewSourcesAndDailyHottest() {
        stubClusterAndFeeds()
        val rows = listOf(
            row("a1", feed1, "2026-12-01T10:00:00Z", 1f),
            row("a2", feed1, "2026-12-01T12:00:00Z", 9f),
            row("a3", feed2, "2026-12-01T13:00:00Z", 2f, summary = null, excerpt = "E3"),
            row("a4", feed2, "2026-12-02T09:00:00Z", 1f),
            row("a5", feed1, "2026-12-02T10:00:00Z", 5f),
        )
        whenever(members.findStorylineRows(any(), any(), any())).thenReturn(rows)

        val result = service.storyline("topic:1", userId)

        assertEquals(42, result.totalMembers)
        assertEquals(listOf("a1", "a2", "a3", "a5"), result.timeline.map { it.articleId })
        assertTrue(result.timeline[0].origin)
        assertTrue(result.timeline[2].newSource)
        assertEquals("E3", result.timeline[2].summary)
        assertEquals("Feed Two", result.timeline[2].feedTitle)
        assertEquals(2, result.standsNow.sourceCount)
        assertEquals(listOf("a2", "a5", "a3"), result.standsNow.recent.map { it.articleId })
    }

    @Test
    fun missingClusterIs404() {
        whenever(aliases.findById(any<String>())).thenReturn(Optional.empty())
        whenever(clusters.findById("missing")).thenReturn(Optional.empty())

        val err = assertThrows<ApiException> { service.storyline("missing", userId) }

        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun noSubscriptionsMeansEmptyTimeline() {
        whenever(aliases.findById(any<String>())).thenReturn(Optional.empty())
        whenever(clusters.findById("topic:1")).thenReturn(Optional.of(cluster()))
        whenever(subscriptions.findFeedIdsByUserId(userId)).thenReturn(emptyList())

        val result = service.storyline("topic:1", userId)

        assertTrue(result.timeline.isEmpty())
        assertEquals(0, result.standsNow.sourceCount)
        assertFalse(result.standsNow.recent.isNotEmpty())
        verify(members, never()).findStorylineRows(any(), any(), any())
    }

    @Test
    fun aliasedClusterResolvesToCurrent() {
        whenever(aliases.findById("old"))
            .thenReturn(Optional.of(TopicClusterAliasEntity(aliasId = "old", clusterId = "topic:1")))
        whenever(aliases.findById("topic:1")).thenReturn(Optional.empty())
        whenever(clusters.findById("topic:1")).thenReturn(Optional.of(cluster()))
        whenever(subscriptions.findFeedIdsByUserId(userId)).thenReturn(emptyList())

        val result = service.storyline("old", userId)

        assertEquals("topic:1", result.cluster.id)
    }

    @Test
    fun selfAliasTerminates() {
        whenever(aliases.findById("topic:1"))
            .thenReturn(Optional.of(TopicClusterAliasEntity(aliasId = "topic:1", clusterId = "topic:1")))
        whenever(clusters.findById("topic:1")).thenReturn(Optional.of(cluster()))
        whenever(subscriptions.findFeedIdsByUserId(userId)).thenReturn(emptyList())

        val result = service.storyline("topic:1", userId)

        assertEquals("topic:1", result.cluster.id)
    }

    @Test
    fun recentFallsBackToAllRowsWhenWindowIsThin() {
        stubClusterAndFeeds()
        val rows = listOf(
            row("old", feed1, "2026-11-02T10:00:00Z", 10f, summary = null),
            row("mid", feed1, "2026-11-12T10:00:00Z", 5f),
            row("new", feed2, "2026-12-02T10:00:00Z", 2f),
        )
        whenever(members.findStorylineRows(any(), any(), any())).thenReturn(rows)

        val result = service.storyline("topic:1", userId)

        assertEquals(listOf("old", "mid", "new"), result.standsNow.recent.map { it.articleId })
        assertEquals(null, result.timeline.first { it.articleId == "old" }.summary)
    }
}
