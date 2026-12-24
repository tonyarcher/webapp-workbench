package timesupapi.articles

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import timesupapi.feeds.AffinityId
import timesupapi.feeds.AffinityRepo
import timesupapi.feeds.FolderEntity
import timesupapi.feeds.FolderRepo
import java.time.Instant
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals

class HomeServiceTest {
    private val userId: UUID = UUID.randomUUID()
    private val world: UUID = UUID.randomUUID()
    private val tech: UUID = UUID.randomUUID()
    private val folders: FolderRepo = mock()
    private val homeQuery: HomeQuery = mock()
    private val listQuery: ArticleListQuery = mock()
    private val states: ArticleStateRepo = mock()
    private val scores: ArticleScoreRepo = mock()
    private val affinity: AffinityRepo = mock()
    private val clusterMembers: TopicClusterMemberRepo = mock()
    private val clusters: TopicClusterRepo = mock()
    private val service = HomeService(folders, homeQuery, listQuery, states, scores, affinity, clusterMembers, clusters)

    private data class Candidate(
        override val folderId: UUID,
        override val articleId: String,
        override val title: String,
        override val hot: Float = 0f,
        override val publishedAt: Instant = Instant.EPOCH,
        override val wasRead: Boolean = false,
    ) : HomeCandidateRow

    @Test
    fun todayTakesTheHottestPerFolderInFolderOrder() {
        stubFolders()
        whenever(homeQuery.hotCandidates(any(), any(), any(), any())).thenReturn(
            listOf(
                Candidate(world, "a1", "World one", hot = 5f),
                Candidate(world, "a2", "World two", hot = 9f),
                Candidate(world, "a3", "World three", hot = 7f),
                Candidate(tech, "b1", "Tech one", hot = 1f),
            ),
        )
        stubHydration(listOf("a2", "a3", "b1"))

        val res = service.build(userId, HomeRequest(mode = "today", perFolder = 2))

        assertEquals(listOf(world.toString(), tech.toString()), res.sections.map { it.folderId })
        assertEquals(listOf("a2", "a3"), res.sections[0].articles.map { it.id })
        assertEquals(listOf("b1"), res.sections[1].articles.map { it.id })
    }

    @Test
    fun interestingCountsAndKeepsTheModelSelectionPerFolder() {
        stubFolders()
        whenever(homeQuery.newestCandidates(any(), any(), any(), any())).thenReturn(
            listOf(
                Candidate(world, "a1", "climate win"),
                Candidate(world, "a3", "oil prices"),
            ),
        )
        stubHydration(listOf("a1"))

        val res = service.build(
            userId,
            HomeRequest(mode = "interesting", perFolder = 1, wordMap = mapOf("climate" to 2.0)),
        )

        assertEquals(2, res.sections.size)
        val worldSection = res.sections.first { it.folderId == world.toString() }
        assertEquals(1, worldSection.matched)
        assertEquals(listOf("a1"), worldSection.articles.map { it.id })
        assertEquals(0, res.sections.first { it.folderId == tech.toString() }.matched)
    }

    @Test
    fun interestingMatchedCountsOnlyUnreadSelectedRows() {
        stubFolders()
        whenever(homeQuery.newestCandidates(any(), any(), any(), any())).thenReturn(
            listOf(
                Candidate(world, "a1", "climate win"),
                Candidate(world, "a2", "climate read", wasRead = true),
            ),
        )
        stubHydration(listOf("a1", "a2"))

        val res = service.build(
            userId,
            HomeRequest(
                mode = "interesting",
                perFolder = 2,
                unreadOnly = false,
                strictness = 0.0,
                wordMap = mapOf("climate" to 2.0),
            ),
        )

        val worldSection = res.sections.first { it.folderId == world.toString() }
        assertEquals(1, worldSection.matched)
        assertEquals(2, worldSection.articles.size)
    }

    @Test
    fun excludedFoldersAreAbsent() {
        stubFolders()
        whenever(homeQuery.hotCandidates(any(), any(), any(), any())).thenReturn(
            listOf(Candidate(world, "a1", "World one"), Candidate(tech, "b1", "Tech one")),
        )
        stubHydration(listOf("a1"))

        val res = service.build(userId, HomeRequest(excludedFolderIds = listOf(tech.toString())))

        assertEquals(listOf(world.toString()), res.sections.map { it.folderId })
    }

    private fun stubFolders() {
        whenever(folders.findByUserIdOrderBySortOrderAscCreatedAtAsc(userId)).thenReturn(
            listOf(
                FolderEntity(id = world, userId = userId, title = "World", sortOrder = 0),
                FolderEntity(id = tech, userId = userId, title = "Tech", sortOrder = 1),
            ),
        )
    }

    private fun stubHydration(ids: List<String>) {
        whenever(listQuery.findByIds(any())).thenReturn(ids.map { row(it) })
        whenever(states.findByUserIdAndArticleIdIn(any(), any())).thenReturn(emptyList())
        whenever(scores.findAllById(any<Iterable<String>>())).thenReturn(emptyList())
        whenever(affinity.findAllById(any<Iterable<AffinityId>>())).thenReturn(emptyList())
        whenever(clusterMembers.findByArticleIdIn(any())).thenReturn(emptyList())
        whenever(clusters.findAllById(any<Iterable<String>>())).thenReturn(emptyList())
    }

    private fun row(id: String): ArticleListRow = ArticleListRow(
        id = id,
        feedId = UUID.randomUUID(),
        guid = id,
        title = id,
        link = null,
        normLink = null,
        domain = null,
        author = null,
        summary = null,
        excerpt = null,
        image = null,
        comments = null,
        publishedAt = Instant.EPOCH,
        fetchedAt = Instant.EPOCH,
        popularity = 0f,
        engagement = 0f,
        hot = 0f,
    )
}
