package timesupapi.facets
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.data.domain.PageImpl
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.domain.Specification
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleRepo
import timesupapi.articles.ArticleStateEntity
import timesupapi.articles.ArticleStateRepo
import timesupapi.clusters.ArticleTopicRepo
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.FolderFeedEntity
import timesupapi.feeds.FolderFeedRepo
import timesupapi.feeds.FolderRepo
import java.time.Instant
import java.util.UUID

class FacetServiceTest {
    private val articles: ArticleRepo = mock()
    private val states: ArticleStateRepo = mock()
    private val topics: ArticleTopicRepo = mock()
    private val feeds: FeedRepo = mock()
    private val folderFeeds: FolderFeedRepo = mock()
    private val folders: FolderRepo = mock()
    private val service = FacetService(articles, states, topics, feeds, folderFeeds, folders)
    private val userId = UUID.randomUUID()
    private val feedId = UUID.randomUUID()
    private val folderId = UUID.randomUUID()

    private fun article(id: String) = ArticleEntity(
        id = id,
        feedId = feedId,
        title = "Title $id",
        author = "Ada",
        excerpt = "x".repeat(2000),
        image = "https://x.example/i.png",
        popularity = 5f,
        publishedAt = Instant.now(),
    )

    private fun stubFullHouse() {
        whenever(articles.findAll(any<Specification<ArticleEntity>>(), any<Pageable>()))
            .thenReturn(PageImpl(listOf(article("a1"), article("a2"))))
        whenever(states.findByUserIdAndArticleIdIn(eq(userId), eq(listOf("a1", "a2")))).thenReturn(
            listOf(ArticleStateEntity(userId = userId, articleId = "a1", starred = true)),
        )
        whenever(feeds.findAllById(eq(listOf(feedId)))).thenReturn(
            listOf(FeedEntity(id = feedId, xmlUrl = "https://f.example/rss", title = "Daily")),
        )
        whenever(folderFeeds.findByFeedIdIn(eq(listOf(feedId)))).thenReturn(
            listOf(FolderFeedEntity(folderId = folderId, feedId = feedId)),
        )
        whenever(folders.findAllById(eq(listOf(folderId)))).thenReturn(
            listOf(timesupapi.feeds.FolderEntity(id = folderId, userId = userId, title = "Energy")),
        )
        val topicCount: ArticleTopicRepo.TopicCount = mock()
        whenever(topicCount.topicKey).thenReturn("phrase:batteries")
        whenever(topicCount.cnt).thenReturn(2L)
        whenever(topics.countByArticleIdIn(eq(listOf("a1", "a2")), any<Pageable>())).thenReturn(listOf(topicCount))
    }

    @Test
    fun facetsMapRowsStatesAndTitles() {
        stubFullHouse()

        val result = service.facets(userId, "batteries")

        assertEquals(2, result.totalScanned)
        assertEquals(false, result.truncated)
        assertEquals("Daily", result.dimensions.first { it.key == "feed" }.values.single().label)
        assertEquals("Energy", result.dimensions.first { it.key == "folder" }.values.single().label)
        assertEquals(1, result.dimensions.first { it.key == "state" }.values.first { it.value == "starred" }.count)
        assertEquals("batteries", result.dimensions.first { it.key == "topic" }.values.single().label)
        assertTrue(result.dimensions.first { it.key == "length" }.values.any { it.value == "medium" && it.count == 2 })
    }

    @Test
    fun emptyResultStillReturnsShapedDimensions() {
        whenever(articles.findAll(any<Specification<ArticleEntity>>(), any<Pageable>()))
            .thenReturn(PageImpl(emptyList<ArticleEntity>()))

        val result = service.facets(userId, "nothing-matches-this")

        assertEquals(0, result.totalScanned)
        assertEquals(9, result.dimensions.size)
    }

    @Test
    fun missingImageAndExcerptCountAsShortNoImage() {
        val bare = article("bare").apply {
            image = null
            excerpt = null
        }
        whenever(articles.findAll(any<Specification<ArticleEntity>>(), any<Pageable>()))
            .thenReturn(PageImpl(listOf(bare)))
        whenever(states.findByUserIdAndArticleIdIn(eq(userId), eq(listOf("bare")))).thenReturn(emptyList())
        whenever(feeds.findAllById(eq(listOf(feedId)))).thenReturn(
            listOf(FeedEntity(id = feedId, xmlUrl = "https://f.example/rss", title = "Daily")),
        )
        whenever(folderFeeds.findByFeedIdIn(eq(listOf(feedId)))).thenReturn(emptyList())
        whenever(folders.findAllById(eq(emptyList<UUID>()))).thenReturn(emptyList())
        whenever(topics.countByArticleIdIn(eq(listOf("bare")), any<Pageable>())).thenReturn(emptyList())

        val result = service.facets(userId, "batteries")

        assertEquals(0, result.dimensions.first { it.key == "media" }.values.single().count)
        assertEquals(1, result.dimensions.first { it.key == "length" }.values.first { it.value == "short" }.count)
    }

    @Test
    fun truncatedWhenPageExceedsScan() {
        val page = PageImpl(listOf(article("a1")), org.springframework.data.domain.PageRequest.of(0, 5000), 9000L)
        whenever(articles.findAll(any<Specification<ArticleEntity>>(), any<Pageable>())).thenReturn(page)
        whenever(states.findByUserIdAndArticleIdIn(eq(userId), eq(listOf("a1")))).thenReturn(emptyList())
        whenever(feeds.findAllById(eq(listOf(feedId)))).thenReturn(
            listOf(FeedEntity(id = feedId, xmlUrl = "https://f.example/rss", title = "Daily")),
        )
        whenever(folderFeeds.findByFeedIdIn(eq(listOf(feedId)))).thenReturn(emptyList())
        whenever(folders.findAllById(eq(emptyList<UUID>()))).thenReturn(emptyList())
        whenever(topics.countByArticleIdIn(eq(listOf("a1")), any<Pageable>())).thenReturn(emptyList())

        val result = service.facets(userId, null)

        assertTrue(result.truncated)
        assertEquals(1, result.totalScanned)
    }
}
