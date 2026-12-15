package timesupapi.clusters
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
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

class SpectrumServiceTest {
    private val clusters: TopicClusterRepo = mock()
    private val members: TopicClusterMemberRepo = mock()
    private val subscriptions: SubscriptionRepo = mock()
    private val aliases: TopicClusterAliasRepo = mock()
    private val feeds: FeedRepo = mock()
    private val service = SpectrumService(clusters, members, subscriptions, aliases, feeds)
    private val userId = UUID.randomUUID()
    private val feed1 = UUID.randomUUID()
    private val feed2 = UUID.randomUUID()
    private val feed3 = UUID.randomUUID()

    private fun cluster() = TopicClusterEntity(
        id = "topic:1",
        label = "battery grid",
        memberCount = 6,
        growthRate = 0.5,
        firstSeen = Instant.parse("2026-12-01T10:00:00Z"),
        lastSeen = Instant.parse("2026-12-01T15:00:00Z"),
    )

    private fun row(
        id: String,
        feedId: UUID,
        link: String,
        normLink: String?,
        at: String,
        hot: Float,
        title: String = "Title $id",
    ): TopicClusterMemberRepo.StorylineRow {
        val r: TopicClusterMemberRepo.StorylineRow = mock()
        whenever(r.id).thenReturn(id)
        whenever(r.title).thenReturn(title)
        whenever(r.feedId).thenReturn(feedId)
        whenever(r.link).thenReturn(link)
        whenever(r.normLink).thenReturn(normLink)
        whenever(r.summary).thenReturn(null)
        whenever(r.excerpt).thenReturn(null)
        whenever(r.hot).thenReturn(hot)
        whenever(r.publishedAt).thenReturn(Instant.parse(at))
        return r
    }

    private fun stubCluster() {
        whenever(aliases.findById(any<String>())).thenReturn(Optional.empty())
        whenever(clusters.findById("topic:1")).thenReturn(Optional.of(cluster()))
        whenever(subscriptions.findFeedIdsByUserId(userId)).thenReturn(listOf(feed1, feed2, feed3))
        whenever(feeds.findAllById(any<Iterable<UUID>>())).thenReturn(
            listOf(
                FeedEntity(id = feed1, xmlUrl = "https://f1.example/rss", title = "Feed One"),
                FeedEntity(id = feed2, xmlUrl = "https://f2.example/rss", title = "Feed Two"),
                FeedEntity(id = feed3, xmlUrl = "https://f3.example/rss", title = "Feed Three"),
            ),
        )
    }

    private fun spectrumRows(): List<TopicClusterMemberRepo.StorylineRow> {
        val longTitle = "A very long headline about the battery plant opening!"
        return listOf(
            row("w1", feed1, "https://wire.example/story", "wire.example/story", "2026-12-01T10:00:00Z", 5f),
            row("w2", feed2, "https://other.example/copy", "wire.example/story", "2026-12-01T11:00:00Z", 1f),
            row("r1", feed1, "https://daily.example/report", "daily.example/report", "2026-12-01T12:00:00Z", 3f),
            row(
                "o1",
                feed2,
                "https://daily.example/opinion/analysis-piece",
                "daily.example/opinion/analysis-piece",
                "2026-12-01T13:00:00Z",
                9f,
            ),
            row("m1", feed3, "https://f3.example/a", null, "2026-12-01T14:00:00Z", 1f, title = longTitle),
            row("m2", feed1, "https://f1.example/b", null, "2026-12-01T15:00:00Z", 2f, title = longTitle.lowercase()),
        )
    }

    @Test
    fun labelsPiecesAndOrdersSpectrum() {
        stubCluster()
        val rows = spectrumRows()
        whenever(members.findStorylineRows(any(), any(), any())).thenReturn(rows)

        val result = service.spectrum("topic:1", userId)

        assertEquals(3, result.outlets[0].count)
        assertEquals("Feed One", result.outlets[0].feedTitle)
        assertEquals(listOf("w1", "r1", "m2", "w2", "m1", "o1"), result.pieces.map { it.articleId })
        assertEquals(
            listOf("primary", "reporting", "reporting", "wire", "wire", "opinion"),
            result.pieces.map {
                it.label
            },
        )
        assertEquals("w1", result.pieces.first { it.articleId == "w2" }.canonicalId)
        assertEquals("m2", result.pieces.first { it.articleId == "m1" }.canonicalId)
    }

    @Test
    fun missingClusterIs404() {
        whenever(aliases.findById(any<String>())).thenReturn(Optional.empty())
        whenever(clusters.findById("missing")).thenReturn(Optional.empty())

        val err = assertThrows<ApiException> { service.spectrum("missing", userId) }

        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun noSubscriptionsMeansEmptySpectrum() {
        whenever(aliases.findById(any<String>())).thenReturn(Optional.empty())
        whenever(clusters.findById("topic:1")).thenReturn(Optional.of(cluster()))
        whenever(subscriptions.findFeedIdsByUserId(userId)).thenReturn(emptyList())

        val result = service.spectrum("topic:1", userId)

        assertTrue(result.outlets.isEmpty())
        assertTrue(result.pieces.isEmpty())
    }

    @Test
    fun aliasChainResolvesThroughHops() {
        val hop = TopicClusterAliasEntity(aliasId = "a1", clusterId = "topic:1")
        whenever(aliases.findById("alias")).thenReturn(Optional.of(hop))
        whenever(aliases.findById("topic:1")).thenReturn(Optional.empty())
        whenever(clusters.findById("topic:1")).thenReturn(Optional.of(cluster()))
        whenever(subscriptions.findFeedIdsByUserId(userId)).thenReturn(emptyList())

        val result = service.spectrum("alias", userId)

        assertEquals("topic:1", result.cluster.id)
    }

    @Test
    fun selfReferentialAliasStops() {
        val self = TopicClusterAliasEntity(aliasId = "loop", clusterId = "loop")
        whenever(aliases.findById("loop")).thenReturn(Optional.of(self))
        whenever(clusters.findById("loop")).thenReturn(Optional.empty())

        val err = assertThrows<ApiException> { service.spectrum("loop", userId) }

        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    private fun edgeRows(): List<TopicClusterMemberRepo.StorylineRow> = listOf(
        row(
            "s1",
            feed1,
            "",
            null,
            "2026-12-01T10:00:00Z",
            1f,
            title = "Short",
        ),
        row(
            "s2",
            feed2,
            "http://bad url/opinion piece",
            null,
            "2026-12-01T11:00:00Z",
            2f,
            title = "Another fairly long headline for a singleton piece",
        ),
    )

    @Test
    fun edgeRowsLabelReporting() {
        stubCluster()
        val rows = edgeRows()
        whenever(members.findStorylineRows(any(), any(), any())).thenReturn(rows)

        val result = service.spectrum("topic:1", userId)

        assertEquals(listOf("reporting", "reporting"), result.pieces.map { it.label })
        assertEquals(2, result.outlets.size)
    }
}
