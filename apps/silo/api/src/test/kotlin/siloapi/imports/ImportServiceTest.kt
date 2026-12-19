package siloapi.imports

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import siloapi.articles.ArticleEntity
import siloapi.articles.ArticleRepo
import siloapi.feeds.FeedEntity
import siloapi.feeds.FeedRepo
import java.time.Instant
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class ImportServiceTest {
    private fun assertSavedFeed(feedId: UUID) {
        val captor = org.mockito.kotlin.argumentCaptor<FeedEntity>()
        verify(em).persist(captor.capture())
        val saved = captor.firstValue
        assertEquals(feedId, saved.id)
        assertEquals("rss", saved.sourceKind)
        assertNotNull(saved.addedAt)
    }

    private fun assertSavedArticles(published: Instant) {
        val captor = org.mockito.kotlin.argumentCaptor<Iterable<ArticleEntity>>()
        verify(articles).saveAll(captor.capture())
        val saved = captor.firstValue.toList()
        assertEquals(published, saved[0].publishedAt)
        assertNotNull(saved[1].publishedAt)
        assertNotNull(saved[1].fetchedAt)
    }

    private fun assertCounts(result: ImportResult) {
        assertEquals(1, result.feeds)
        assertEquals(2, result.articles)
    }

    private val feeds: FeedRepo = mock()
    private val articles: ArticleRepo = mock()
    private val em: jakarta.persistence.EntityManager = mock()
    private val service = ImportService(feeds, articles, em)

    @Test
    fun appliesFeedsAndArticlesWithDefaults() {
        val feedId = UUID.randomUUID()
        val published = Instant.parse("2026-01-01T00:00:00Z")
        val body = ImportBody(
            feeds = listOf(ImportFeed(id = feedId, xmlUrl = "https://x/feed.xml", title = "X", addedAt = published)),
            articles = listOf(
                ImportArticle(
                    id = "a1",
                    feedId = feedId,
                    title = "Hello",
                    publishedAt = published,
                ),
                ImportArticle(id = "a2", feedId = feedId, title = "Defaulted"),
            ),
        )
        val result = service.apply(body)
        assertCounts(result)
        assertSavedFeed(feedId)
        assertSavedArticles(published)
    }

    @Test
    fun ignoresBodyAdjacentFieldsInImportPayload() {
        val feedId = UUID.randomUUID()
        val raw = """
            {"feeds":[],"articles":[{
              "id":"a1","feedId":"$feedId","title":"Title","link":"https://example.test/1",
              "domain":"example.test","summary":"secret summary","excerpt":"secret excerpt",
              "image":"https://example.test/img.png","author":"Author","canonicalUrl":"https://example.test/c",
              "comments":7
            }]}
        """.trimIndent()
        val body = com.fasterxml.jackson.databind.ObjectMapper()
            .findAndRegisterModules()
            .readValue(raw, ImportBody::class.java)

        service.apply(body)

        assertOnlySlimFieldsSaved()
    }

    private fun assertOnlySlimFieldsSaved() {
        val captor = org.mockito.kotlin.argumentCaptor<Iterable<ArticleEntity>>()
        verify(articles).saveAll(captor.capture())
        val saved = captor.firstValue.single()
        assertEquals("a1", saved.id)
        assertEquals("Title", saved.title)
        assertEquals("https://example.test/1", saved.link)
        assertEquals("example.test", saved.domain)
        assertNull(saved.summary)
        assertNull(saved.excerpt)
        assertNull(saved.image)
        assertNull(saved.author)
        assertNull(saved.canonicalUrl)
        assertNull(saved.comments)
    }

    @Test
    fun rejectsFeedWithoutId() {
        val body = ImportBody(feeds = listOf(ImportFeed(xmlUrl = "https://x/feed.xml")))
        val err = kotlin.test.assertFailsWith<siloapi.web.ApiException> { service.apply(body) }
        assertEquals("feed id required", err.message)
    }

    @Test
    fun rejectsFeedWithoutXmlUrl() {
        val body = ImportBody(feeds = listOf(ImportFeed(id = UUID.randomUUID())))
        val err = kotlin.test.assertFailsWith<siloapi.web.ApiException> { service.apply(body) }
        assertEquals("feed xmlUrl required", err.message)
    }

    @Test
    fun rejectsArticleWithoutIdOrFeed() {
        val noId = ImportBody(articles = listOf(ImportArticle(feedId = UUID.randomUUID())))
        assertEquals(
            "article id required",
            kotlin.test.assertFailsWith<siloapi.web.ApiException> {
                service.apply(noId)
            }.message,
        )
        val noFeed = ImportBody(articles = listOf(ImportArticle(id = "a1")))
        assertEquals(
            "article feedId required",
            kotlin.test.assertFailsWith<siloapi.web.ApiException> {
                service.apply(noFeed)
            }.message,
        )
    }

    @Test
    fun appliesFeedWithoutAddedAt() {
        val body = ImportBody(feeds = listOf(ImportFeed(id = UUID.randomUUID(), xmlUrl = "https://y/feed.xml")))
        assertEquals(1, service.apply(body).feeds)
    }

    @Test
    fun emptyBodyAppliesNothing() {
        val result = service.apply(ImportBody())
        assertEquals(0, result.feeds)
        assertEquals(0, result.articles)
        verify(em, org.mockito.kotlin.never()).persist(any<FeedEntity>())
        verify(articles).saveAll(any<Iterable<ArticleEntity>>())
    }
}
