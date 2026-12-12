package timesupapi.reddit

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val NOW2 = 1_790_000_000_000L

private fun child2(
    selftext: String = "body",
    scoreJson: String = "42",
    commentsJson: String = "7",
    createdJson: String = "1793527200.0",
    thumbnailJson: String = "\"self\"",
): String =
    """{"kind":"t3","data":{"id":"abc","name":"t3_abc","title":"T","selftext":"$selftext","selftext_html":null,"score":$scoreJson,"num_comments":$commentsJson,"author":"alice","permalink":"/r/x/comments/abc/t/","created_utc":$createdJson,"thumbnail":$thumbnailJson}}"""

private fun listing2(vararg children: String) = """{"data":{"children":[${children.joinToString(",")}]}}"""

class RedditNormalizeBranchTest {
    @Test
    fun noSignalsWhenFlintAndCountsMissing() {
        val json = child2(selftext = "plain only", scoreJson = "null", commentsJson = "null")
        val items = normalizeListing(listing2(json), NOW2)
        assertEquals("plain only", items[0].summary)
    }

    @Test
    fun blankSelftextAndNoHtmlGivesSignalsOnlySummary() {
        val json = child2(selftext = "", scoreJson = "null", commentsJson = "null")
        val item = normalizeListing(listing2(json), NOW2)[0]
        assertEquals(null, item.content)
        assertEquals(null, item.summary)
    }

    @Test
    fun negativeCreatedFallsBackToNow() {
        val item = normalizeListing(listing2(child2(createdJson = "-5")), NOW2)[0]
        assertEquals(NOW2, item.published)
    }

    @Test
    fun emptyAndPlaceholderThumbnailsHaveNoMedia() {
        assertNull(normalizeListing(listing2(child2(thumbnailJson = "\"\"")), NOW2)[0].media)
        assertNull(normalizeListing(listing2(child2(thumbnailJson = "\"default\"")), NOW2)[0].media)
        assertNull(normalizeListing(listing2(child2(thumbnailJson = "\"draft:abc\"")), NOW2)[0].media)
    }

    @Test
    fun blankHtmlFallsBackToPlainTextParagraphs() {
        val base = child2(selftext = """one <two> & three\nline\n\nsecond para""")
        val withHtml = base.replace(""""selftext_html":null""", """"selftext_html":"   """")
        val item = normalizeListing(listing2(withHtml), NOW2)[0]
        val content = item.content ?: ""
        assertTrue(content.contains("&lt;two&gt;"), content)
        assertTrue(content.contains("one &lt;two&gt;"), content)
        assertTrue(content.contains("<br>"), content)
        assertTrue(content.contains("<p>second para</p>"), content)
    }

    @Test
    fun entitiesDecodeInsideHtmlBody() {
        val base = child2(selftext = "")
        val escaped = """"selftext_html":"&lt;p&gt;&quot;q&quot; it's a &amp; b&lt;/p&gt;""""
        val withHtml = base.replace("\"selftext_html\":null", escaped)
        val item = normalizeListing(listing2(withHtml), NOW2)[0]
        val content = item.content ?: ""
        assertTrue(content.contains("\"q\""), content)
        assertTrue(content.contains("it's a &amp; b"), content)
    }

    @Test
    fun longBodyCapsContentAndSummary() {
        val long = "x".repeat(25_000)
        val item = normalizeListing(
            listing2(child2(selftext = long, scoreJson = "null", commentsJson = "null")),
            NOW2,
        )[0]
        assertEquals(20_000, item.content!!.length)
        assertEquals(500, item.summary!!.length)
    }
}
