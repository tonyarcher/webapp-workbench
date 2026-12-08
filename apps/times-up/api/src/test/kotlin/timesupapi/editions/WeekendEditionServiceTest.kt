package timesupapi.editions

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleListQuery
import timesupapi.articles.ArticleRepo
import timesupapi.articles.ArticleStateEntity
import timesupapi.articles.ArticleStateRepo
import timesupapi.clusters.TopicClusterEntity
import timesupapi.clusters.TopicClusterMemberEntity
import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.interests.SourceEntity
import timesupapi.interests.SourceRepo
import java.time.Instant
import java.util.UUID

class WeekendEditionServiceTest {
    private val clusters: TopicClusterRepo = mock()
    private val members: TopicClusterMemberRepo = mock()
    private val states: ArticleStateRepo = mock()
    private val articles: ArticleRepo = mock()
    private val articleQuery: ArticleListQuery = mock()
    private val editions: EditionRepo = mock()
    private val subs: SubscriptionRepo = mock()
    private val sources: SourceRepo = mock()
    private val service =
        WeekendEditionService(clusters, members, states, articles, articleQuery, editions, subs, sources)

    private val uid: UUID = UUID.randomUUID()
    private val feedA: UUID = UUID.randomUUID()
    private val now: Instant = Instant.parse("2026-12-06T15:00:00Z")

    private fun article(id: String, words: Int?) =
        ArticleEntity(id = id, feedId = feedA, guid = id, title = "Title $id", bodyWords = words)

    private fun stubFeeds() {
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(feedA))
        whenever(sources.findByUserId(uid)).thenReturn(listOf(SourceEntity(feedId = feedA)))
        whenever(clusters.findAll(any<org.springframework.data.domain.Sort>())).thenReturn(
            listOf(
                TopicClusterEntity(id = "c1", label = "Big Story", memberCount = 40),
                TopicClusterEntity(id = "c2", label = "Second", memberCount = 30),
                TopicClusterEntity(id = "c3", label = "Third", memberCount = 20),
            ),
        )
    }

    private fun stubMembersAndStarred() {
        whenever(members.findByClusterId("c1")).thenReturn(
            listOf(TopicClusterMemberEntity(clusterId = "c1", articleId = "a1")),
        )
        whenever(members.findByClusterId("c2")).thenReturn(
            listOf(TopicClusterMemberEntity(clusterId = "c2", articleId = "a8")),
        )
        whenever(members.findByClusterId("c3")).thenReturn(
            listOf(TopicClusterMemberEntity(clusterId = "c3", articleId = "ax")),
        )
        whenever(states.findByUserIdAndStarredTrue(uid)).thenReturn(
            listOf(
                ArticleStateEntity(userId = uid, articleId = "a1", starred = true),
                ArticleStateEntity(userId = uid, articleId = "a5", starred = true),
                ArticleStateEntity(userId = uid, articleId = "old1", starred = true),
            ),
        )
    }

    private fun stubArticleMap() {
        whenever(articles.findAllById(any<List<String>>())).thenAnswer { invocation ->
            (invocation.getArgument<Collection<String>>(0)).map { id ->
                when (id) {
                    "ax" -> ArticleEntity(
                        id = id,
                        feedId = UUID(0, 0),
                        guid = id,
                        title = "Title $id",
                        bodyWords = 3000,
                    )

                    "old1" -> article(id, 3000).also { it.publishedAt = Instant.parse("2026-10-01T00:00:00Z") }

                    else -> article(id, 3000)
                }
            }
        }
    }

    private fun stubCandidatesAndExcerpts() {
        whenever(articles.longformCandidates(any(), any(), any(), any())).thenReturn(
            listOf(article("a2", 9000), article("a6", 8000)),
        )
        whenever(articles.deepReadCandidates(any(), any(), any(), any())).thenReturn(
            listOf(article("a1", 3000), article("a3", 3000)),
        )
        whenever(articleQuery.findExcerpts(any<Collection<String>>())).thenReturn(
            mapOf(
                "a1" to "excerpt one",
                "a2" to "excerpt two",
                "a3" to "excerpt three",
            ),
        )
        whenever(editions.save(any<EditionEntity>())).thenAnswer { it.getArgument<EditionEntity>(0) }
    }

    @Test
    fun buildsFourSectionsWithExclusionsAndCaps() {
        stubFeeds()
        stubMembersAndStarred()
        stubArticleMap()
        stubCandidatesAndExcerpts()

        val edition = service.buildWeekendEdition(uid, now)

        assertEquals("weekend-edition", edition.model)
        assertEquals("ready", edition.status)
        assertSections(edition.body ?: "")
    }

    private fun assertSections(body: String) {
        assertTrue(body.contains("Biggest stories this week"), "clusters section present")
        assertTrue(body.contains("Your starred gems"), "starred section present")
        assertTrue(body.contains("Worth an hour"), "longform section present")
        assertTrue(body.contains("Three deep reads"), "deep reads section present")
        assertTrue(body.contains("\"a3\""), "deep reads include the unused article")
    }

    @Test
    fun emptyFeedsStillPersistsAnEmptyEdition() {
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(emptyList())
        whenever(sources.findByUserId(uid)).thenReturn(emptyList())
        whenever(clusters.findAll(any<org.springframework.data.domain.Sort>())).thenReturn(emptyList())
        whenever(states.findByUserIdAndStarredTrue(uid)).thenReturn(emptyList())
        whenever(articleQuery.findExcerpts(any<Collection<String>>())).thenReturn(emptyMap())
        whenever(editions.save(any<EditionEntity>())).thenAnswer { it.getArgument<EditionEntity>(0) }

        val edition = service.buildWeekendEdition(uid, now)

        assertEquals("weekend-edition", edition.model)
        assertTrue(!(edition.body ?: "").contains("Biggest stories"), "no sections without feeds")
    }
}
