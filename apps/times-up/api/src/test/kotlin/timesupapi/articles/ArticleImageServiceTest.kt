package timesupapi.articles

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.feeds.SubscriptionRepo
import timesupapi.fetch.PageFetcher
import timesupapi.interests.SourceRepo
import timesupapi.platform.ApiException
import java.time.Instant
import java.util.Optional
import java.util.UUID

class ArticleImageServiceTest {
    private val page = "https://example.com/article"

    @Test
    fun readsAdvertisedImagesInPriorityOrder() {
        val html = """
            <html><head>
              <meta property="og:image" content="https://cdn.example.com/hero.jpg">
              <meta name="twitter:image" content="https://cdn.example.com/card.jpg">
              <link rel="image_src" href="https://cdn.example.com/legacy.jpg">
            </head></html>
        """.trimIndent()
        assertEquals("https://cdn.example.com/hero.jpg", metaImage(html, page))
    }

    @Test
    fun skipsUnsafeOrNonHttpsImages() {
        val html = """
            <html><head>
              <meta property="og:image" content="data:image/png;base64,AAAA">
              <meta name="twitter:image" content="http://cdn.example.com/card.jpg">
            </head></html>
        """.trimIndent()
        assertNull(metaImage(html, page))
    }

    @Test
    fun storesTheDiscoveredImageOnce() {
        val articles = mock<ArticleRepo>()
        val subs = mock<SubscriptionRepo>()
        val pages = mock<PageFetcher>()
        val feedId = UUID.randomUUID()
        val article = ArticleEntity(
            id = "a1",
            feedId = feedId,
            guid = "g",
            title = "A story",
            link = page,
            publishedAt = Instant.parse("2026-01-01T00:00:00Z"),
            fetchedAt = Instant.parse("2026-01-01T00:00:00Z"),
        )
        whenever(articles.findById("a1")).thenReturn(Optional.of(article))
        whenever(subs.findFeedIdsByUserId(any())).thenReturn(listOf(feedId))
        whenever(pages.fetchHtml(page)).thenReturn(
            """<html><head><meta property="og:image" content="https://cdn.example.com/hero.jpg"></head></html>""",
        )
        whenever(articles.save(any<ArticleEntity>())).thenReturn(article)

        val result = ArticleImageService(articles, subs, mock<SourceRepo>(), pages).findForUser(UUID.randomUUID(), "a1")

        assertEquals("https://cdn.example.com/hero.jpg", result.image)
        assertEquals("https://cdn.example.com/hero.jpg", article.image)
        verify(articles).save(article)
    }

    @Test
    fun resolvesRelativeImageUrlsAgainstTheArticlePage() {
        val html = """<html><head><meta property="og:image" content="/images/hero.jpg"></head></html>"""
        assertEquals("https://example.com/images/hero.jpg", metaImage(html, page))
    }

    @Test
    fun findsImageFromLegacyFallback() {
        val html = """<html><head><link rel="image_src" href="https://cdn.example.com/legacy.jpg"></head></html>"""
        assertEquals("https://cdn.example.com/legacy.jpg", metaImage(html, page))
    }

    @Test
    fun rejectsArticlesOutsideTheUserLibrary() {
        val articles = mock<ArticleRepo>()
        val subs = mock<SubscriptionRepo>()
        val pages = mock<PageFetcher>()
        val article = ArticleEntity(
            id = "a1",
            feedId = UUID.randomUUID(),
            guid = "g",
            title = "A story",
            link = page,
            publishedAt = Instant.parse("2026-01-01T00:00:00Z"),
            fetchedAt = Instant.parse("2026-01-01T00:00:00Z"),
        )
        whenever(articles.findById("a1")).thenReturn(Optional.of(article))
        whenever(subs.findFeedIdsByUserId(any())).thenReturn(emptyList())

        val ex = assertThrows(ApiException::class.java) {
            ArticleImageService(articles, subs, mock<SourceRepo>(), pages).findForUser(UUID.randomUUID(), "a1")
        }
        assertEquals(HttpStatus.NOT_FOUND, ex.status)
    }

    private fun serviceWithArticle(pages: PageFetcher): ArticleImageService {
        val articles = mock<ArticleRepo>()
        val subs = mock<SubscriptionRepo>()
        val feedId = UUID.randomUUID()
        val article = ArticleEntity(
            id = "a1",
            feedId = feedId,
            guid = "g",
            title = "A story",
            link = page,
            publishedAt = Instant.parse("2026-01-01T00:00:00Z"),
            fetchedAt = Instant.parse("2026-01-01T00:00:00Z"),
        )
        whenever(articles.findById("a1")).thenReturn(Optional.of(article))
        whenever(subs.findFeedIdsByUserId(any())).thenReturn(listOf(feedId))
        return ArticleImageService(articles, subs, mock<SourceRepo>(), pages)
    }

    @Test
    fun returnsNoImageWhenFetchFails() {
        val pages = mock<PageFetcher>()
        whenever(pages.fetchHtml(page)).thenThrow(IllegalStateException("fetch failed"))
        val service = serviceWithArticle(pages)

        val result = service.findForUser(UUID.randomUUID(), "a1")
        assertNull(result.image)
        assertFalse(result.fetched)
    }

    @Test
    fun returnsNoImageWhenPageHasNoMetadata() {
        val pages = mock<PageFetcher>()
        whenever(pages.fetchHtml(page)).thenReturn("<html><head></head></html>")
        val service = serviceWithArticle(pages)

        val result = service.findForUser(UUID.randomUUID(), "a1")
        assertNull(result.image)
        assertTrue(result.fetched)
    }

    @Test
    fun doesNotRewriteAnImageItAlreadyHas() {
        val articles = mock<ArticleRepo>()
        val subs = mock<SubscriptionRepo>()
        val pages = mock<PageFetcher>()
        val feedId = UUID.randomUUID()
        val image = "https://cdn.example.com/hero.jpg"
        val article = articleWithImage(image, feedId)
        whenever(articles.findById("a1")).thenReturn(Optional.of(article))
        whenever(subs.findFeedIdsByUserId(any())).thenReturn(listOf(feedId))
        whenever(pages.fetchHtml(page)).thenReturn(
            """<html><head><meta property="og:image" content="$image"></head></html>""",
        )

        assertEquals(
            image,
            ArticleImageService(articles, subs, mock<SourceRepo>(), pages).findForUser(UUID.randomUUID(), "a1").image,
        )
        verify(articles, never()).save(any<ArticleEntity>())
    }

    private fun articleWithImage(image: String, feedId: UUID) = ArticleEntity(
        id = "a1",
        feedId = feedId,
        guid = "g",
        title = "A story",
        link = page,
        image = image,
        publishedAt = Instant.parse("2026-01-01T00:00:00Z"),
        fetchedAt = Instant.parse("2026-01-01T00:00:00Z"),
    )
}
