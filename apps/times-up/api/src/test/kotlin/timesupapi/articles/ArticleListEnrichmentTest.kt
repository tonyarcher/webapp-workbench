package timesupapi.articles

import org.mockito.Mockito.mock
import org.mockito.Mockito.`when`
import org.mockito.kotlin.any
import timesupapi.clusters.TopicClusterEntity
import timesupapi.clusters.TopicClusterMemberEntity
import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import timesupapi.feeds.AffinityEntity
import timesupapi.feeds.AffinityId
import timesupapi.feeds.AffinityRepo
import java.time.Instant
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ArticleListEnrichmentTest {
    @Test
    fun enrichContextHandlesEmptyRows() {
        val states = mock<ArticleStateRepo>()
        val scores = mock<ArticleScoreRepo>()
        val affinity = mock<AffinityRepo>()
        val members = mock<TopicClusterMemberRepo>()
        val clusters = mock<TopicClusterRepo>()
        `when`(states.findByUserIdAndArticleIdIn(any<UUID>(), any<List<String>>())).thenReturn(emptyList())
        val ctx = enrichContext(UUID.randomUUID(), states, scores, affinity, members, clusters, emptyList())
        assertTrue(ctx.states.isEmpty())
        assertTrue(ctx.scores.isEmpty())
        assertTrue(ctx.affinity.isEmpty())
        assertTrue(ctx.clusters.isEmpty())
    }

    @Test
    fun enrichesRowsAndRanksNeed() {
        val userId = UUID.randomUUID()
        val feedId = UUID.randomUUID()
        val now = Instant.now()
        val rowA = row("a", feedId, now.minusSeconds(100), "a.com", "aa")
        val rowB = row("b", feedId, now.minusSeconds(200), "b.com", "bb")
        val ctx =
            enrichContext(
                userId,
                statesRepo(userId),
                scoresRepo(),
                affinityRepo(userId, feedId),
                membersRepo(),
                clustersRepo(),
                listOf(rowA, rowB),
            )
        assertEquals("L2", enrichedJson(rowA, ctx).clusterLabel)
        assertNull(enrichedJson(rowB, ctx).clusterLabel)
        assertEquals("a", needRanked(listOf(rowB, rowA), ctx).first().id)
    }

    private fun statesRepo(userId: UUID) = mock<ArticleStateRepo>().also {
        `when`(
            it.findByUserIdAndArticleIdIn(any<UUID>(), any<List<String>>()),
        ).thenReturn(listOf(ArticleStateEntity(userId = userId, articleId = "b", read = true)))
    }
    private fun scoresRepo() = mock<ArticleScoreRepo>().also {
        `when`(
            it.findAllById(any<Iterable<String>>()),
        ).thenReturn(listOf(ArticleScoreEntity(articleId = "a", worthy = 0.9, interest = 0.9)))
    }
    private fun affinityRepo(userId: UUID, feedId: UUID) = mock<AffinityRepo>().also {
        `when`(
            it.findAllById(any<Iterable<AffinityId>>()),
        ).thenReturn(listOf(AffinityEntity(userId = userId, key = "aff:feed:$feedId", value = 2f)))
    }
    private fun membersRepo() = mock<TopicClusterMemberRepo>().also {
        `when`(
            it.findByArticleIdIn(any<Collection<String>>()),
        ).thenReturn(
            listOf(
                TopicClusterMemberEntity(clusterId = "c1", articleId = "a"),
                TopicClusterMemberEntity(clusterId = "c2", articleId = "a"),
            ),
        )
    }
    private fun clustersRepo() = mock<TopicClusterRepo>().also {
        `when`(
            it.findAllById(any<Iterable<String>>()),
        ).thenReturn(
            listOf(
                TopicClusterEntity(id = "c1", label = "L1", growthRate = 1.0),
                TopicClusterEntity(id = "c2", label = "L2", growthRate = 2.0),
            ),
        )
    }

    private fun row(id: String, feedId: UUID, publishedAt: Instant, domain: String, author: String) = ArticleListRow(
        id = id,
        feedId = feedId,
        guid = id,
        title = id,
        link = "https://$domain/$id",
        normLink = "https://$domain/$id",
        domain = domain,
        author = author,
        summary = null,
        excerpt = null,
        image = null,
        comments = null,
        publishedAt = publishedAt,
        fetchedAt = Instant.EPOCH,
        popularity = 0f,
        engagement = 0f,
        hot = 0f,
    )
}
