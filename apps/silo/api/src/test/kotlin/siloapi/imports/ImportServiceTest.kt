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
                    fetchedAt = published,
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

    @Test
    fun rejectsImportPastFeedRowCap() {
        org.mockito.kotlin.whenever(feeds.count()).thenReturn(siloapi.library.LibraryPolicy.MAX_FEEDS)
        val body = ImportBody(feeds = listOf(ImportFeed(id = UUID.randomUUID(), xmlUrl = "https://x/feed.xml")))
        val err = kotlin.test.assertFailsWith<siloapi.web.ApiException> { service.apply(body) }
        assertEquals(org.springframework.http.HttpStatus.CONTENT_TOO_LARGE, err.status)
        assertEquals("feed row cap exceeded", err.message)
        verify(em, org.mockito.kotlin.never()).persist(any<FeedEntity>())
    }

    @Test
    fun updatingExistingRowsIsAllowedAtTheRowCap() {
        val feedId = UUID.randomUUID()
        val now = Instant.parse("2026-12-18T12:00:00Z")
        org.mockito.kotlin.whenever(feeds.count()).thenReturn(siloapi.library.LibraryPolicy.MAX_FEEDS)
        org.mockito.kotlin.whenever(feeds.findAllById(any<Iterable<UUID>>())).thenReturn(
            listOf(FeedEntity(id = feedId, xmlUrl = "https://x/feed.xml", title = "X", addedAt = now)),
        )
        org.mockito.kotlin.whenever(feeds.existsById(feedId)).thenReturn(true)
        org.mockito.kotlin.whenever(feeds.save(any<FeedEntity>())).thenAnswer { it.arguments[0] as FeedEntity }
        org.mockito.kotlin.whenever(articles.count()).thenReturn(siloapi.library.LibraryPolicy.MAX_ARTICLES)
        org.mockito.kotlin.whenever(articles.findAllById(any<Iterable<String>>())).thenReturn(
            listOf(ArticleEntity(id = "a1", feedId = feedId, title = "A", publishedAt = now, fetchedAt = now)),
        )
        org.mockito.kotlin.whenever(articles.saveAll(any<Iterable<ArticleEntity>>())).thenReturn(emptyList())
        val body = ImportBody(
            feeds = listOf(ImportFeed(id = feedId, xmlUrl = "https://x/feed.xml")),
            articles = listOf(ImportArticle(id = "a1", feedId = feedId)),
        )

        val result = service.apply(body)

        assertEquals(1, result.feeds)
        assertEquals(1, result.articles)
        verify(feeds).save(any<FeedEntity>())
        verify(em, org.mockito.kotlin.never()).persist(any<FeedEntity>())
    }

    @Test
    fun rejectsImportPastArticleRowCap() {
        org.mockito.kotlin.whenever(articles.count()).thenReturn(siloapi.library.LibraryPolicy.MAX_ARTICLES)
        val body = ImportBody(articles = listOf(ImportArticle(id = "a1", feedId = UUID.randomUUID())))
        val err = kotlin.test.assertFailsWith<siloapi.web.ApiException> { service.apply(body) }
        assertEquals(org.springframework.http.HttpStatus.CONTENT_TOO_LARGE, err.status)
        assertEquals("article row cap exceeded", err.message)
        verify(articles, org.mockito.kotlin.never()).saveAll(any<Iterable<ArticleEntity>>())
    }
}
