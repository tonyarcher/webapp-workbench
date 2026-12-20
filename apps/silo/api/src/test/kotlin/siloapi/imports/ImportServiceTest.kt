package siloapi.imports

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import siloapi.articles.ArticleEntity
import siloapi.articles.ArticleRepo
import siloapi.feeds.FeedEntity
import siloapi.feeds.FeedRepo
import java.time.Instant
import java.util.Optional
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
        whenever(feeds.findByXmlUrl("https://x/feed.xml")).thenReturn(null as FeedEntity?)
        whenever(feeds.findById(feedId)).thenReturn(Optional.empty<FeedEntity>())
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
    fun normalizesFeedUrlAndMergesCollisionToExistingFeed() {
        val existingId = UUID.randomUUID()
        val incomingId = UUID.randomUUID()
        stubCanonicalCollision(existingId, incomingId)

        val body = ImportBody(
            feeds = listOf(ImportFeed(id = incomingId, xmlUrl = "  HTTPS://EXAMPLE.COM:443/feed.xml/  ", title = "X")),
            articles = listOf(ImportArticle(id = "a1", feedId = incomingId, title = "Hello")),
        )
        val result = service.apply(body)

        assertEquals(1, result.feeds)
        assertSavedCanonicalMerge(existingId)
    }

    private fun stubCanonicalCollision(existingId: UUID, incomingId: UUID) {
        val existing = FeedEntity(
            id = existingId,
            xmlUrl = "https://example.com/feed.xml",
            addedAt = Instant.parse("2026-01-01T00:00:00Z"),
        )
        whenever(feeds.findByXmlUrl("https://example.com/feed.xml")).thenReturn(existing as FeedEntity?)
        whenever(feeds.findById(incomingId)).thenReturn(Optional.empty<FeedEntity>())
        whenever(feeds.save(any<FeedEntity>())).thenAnswer { it.arguments[0] as FeedEntity }
    }

    private fun assertSavedCanonicalMerge(existingId: UUID) {
        val feedCaptor = org.mockito.kotlin.argumentCaptor<FeedEntity>()
        verify(feeds).save(feedCaptor.capture())
        assertEquals(existingId, feedCaptor.firstValue.id)
        assertEquals("https://example.com/feed.xml", feedCaptor.firstValue.xmlUrl)

        val articleCaptor = org.mockito.kotlin.argumentCaptor<Iterable<ArticleEntity>>()
        verify(articles).saveAll(articleCaptor.capture())
        val saved = articleCaptor.firstValue.toList()
        assertEquals(existingId, saved[0].feedId)
    }

    @Test
    fun mergesExistingIdRowIntoCanonicalUrlRow() {
        val canonicalId = UUID.randomUUID()
        val duplicateId = UUID.randomUUID()
        val byUrl = FeedEntity(id = canonicalId, xmlUrl = "https://example.com/feed.xml")
        val byId = FeedEntity(id = duplicateId, xmlUrl = "https://old.example.com/feed.xml")
        whenever(feeds.findByXmlUrl("https://example.com/feed.xml")).thenReturn(byUrl as FeedEntity?)
        whenever(feeds.findById(duplicateId)).thenReturn(Optional.of(byId))
        whenever(feeds.save(any<FeedEntity>())).thenAnswer { it.arguments[0] as FeedEntity }
        val query: jakarta.persistence.Query = mock()
        whenever(em.createQuery(any<String>())).thenReturn(query)
        whenever(query.setParameter(any<String>(), any())).thenReturn(query)
        whenever(query.executeUpdate()).thenReturn(1)

        val body = ImportBody(
            feeds = listOf(ImportFeed(id = duplicateId, xmlUrl = "https://example.com/feed.xml", title = "X")),
            articles = listOf(ImportArticle(id = "a1", feedId = duplicateId, title = "Hello")),
        )
        service.apply(body)

        verify(query).setParameter("keep", canonicalId)
        verify(query).setParameter("drop", duplicateId)
        verify(feeds).delete(byId)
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
        val id = UUID.randomUUID()
        whenever(feeds.findByXmlUrl("https://y/feed.xml")).thenReturn(null as FeedEntity?)
        whenever(feeds.findById(id)).thenReturn(Optional.empty<FeedEntity>())
        val body = ImportBody(feeds = listOf(ImportFeed(id = id, xmlUrl = "https://y/feed.xml")))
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
