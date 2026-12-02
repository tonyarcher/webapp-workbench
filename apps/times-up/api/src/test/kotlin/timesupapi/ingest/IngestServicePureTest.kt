package timesupapi.ingest

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import timesupapi.articles.ArticleEntity
import java.time.Instant
import java.util.UUID

class IngestServicePureTest {
    @Test
    fun sameContentComparesAllFields() {
        val base = article()
        assertTrue(base.sameContent(article()))
        assertFalse(base.sameContent(article(title = "other")))
        assertFalse(base.sameContent(article(link = "https://other.example")))
        assertFalse(base.sameContent(article(image = "img2")))
        assertFalse(base.sameContent(article().apply { publishedAt = Instant.EPOCH.plusSeconds(1) }))
        assertFalse(base.sameContent(article(excerpt = "different")))
    }

    @Test
    fun sameExcerptHandlesNullKey() {
        assertTrue(article(excerpt = "abc").sameExcerpt(article(excerpt = "abc")))
        assertFalse(article(excerpt = "abc").sameExcerpt(article(excerpt = "abd")))
    }

    @Test
    fun sameExcerptComparesHeadForPlainKey() {
        val plain = article(excerpt = "abc", excerptKey = "k/plain")
        assertTrue(plain.sameExcerpt(article(excerpt = "abcdef")))
        assertFalse(plain.sameExcerpt(article(excerpt = "ab")))
        assertFalse(article(excerpt = null, excerptKey = "k/plain").sameExcerpt(article(excerpt = null)))
    }

    @Test
    fun sameExcerptComparesDigestForGzipKey() {
        val keyed = article(excerpt = "head", excerptKey = "k/ab12.txt.gz")
        assertFalse(keyed.sameExcerpt(article(excerpt = "other")))
    }

    @Test
    fun movedFeedUrlCoversAllCases() {
        assertNull(movedFeedUrl(false, "https://b.example", "https://a.example"))
        assertNull(movedFeedUrl(true, null, "https://a.example"))
        assertNull(movedFeedUrl(true, "https://a.example", "https://a.example"))
        assertEquals("https://b.example", movedFeedUrl(true, "https://b.example", "https://a.example"))
    }

    private fun article(
        title: String = "t",
        link: String? = "https://example.com",
        image: String? = "img",
        excerpt: String? = "abc",
        excerptKey: String? = null,
    ) = ArticleEntity(
        id = "a", feedId = UUID.randomUUID(), guid = "g", title = title, link = link,
        image = image, excerpt = excerpt, excerptKey = excerptKey, publishedAt = Instant.EPOCH,
    )
}
