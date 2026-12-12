package timesupapi.newsletter

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class NewsletterParseTest {
    private fun mail(html: String? = null, text: String? = null) = InboundMail(
        fromAddress = "alice@substack.com",
        fromName = "Alice",
        subject = "Issue 12",
        messageId = "m12@substack.com",
        dateEpochMs = 1_700_000_000_000L,
        textBody = text,
        htmlBody = html,
        webUrl = "https://alice.substack.com/p/issue-12",
    )

    @Test
    fun htmlIsSanitizedAndGuidUsesMessageId() {
        val item = mailToItem(mail(html = "<p>Hi</p><script>alert(1)</script><img src=\"https://x/i.png\">"), 42L)
        assertEquals("newsletter:m12@substack.com", item.guid)
        assertEquals("https://alice.substack.com/p/issue-12", item.link)
        val content = item.content ?: ""
        assertTrue(content.contains("<p>Hi</p>"), content)
        assertTrue(!content.contains("script"), content)
        assertEquals("https://x/i.png", item.media)
        assertEquals(1_700_000_000_000L, item.published)
    }

    @Test
    fun textBecomesEscapedParagraphs() {
        val item = mailToItem(mail(text = "a <b>bold</b> claim\n\nsecond para"), 42L)
        val content = item.content ?: ""
        assertTrue(content.contains("&lt;b&gt;bold&lt;/b&gt;"), content)
        assertTrue(content.contains("<p>second para</p>"), content)
    }

    @Test
    fun missingMessageIdFallsBackToContentHash() {
        val noId = mail(text = "body").copy(messageId = null, dateEpochMs = null, webUrl = "javascript:alert(1)")
        val item = mailToItem(noId, 42L)
        assertTrue(item.guid.startsWith("newsletter:"), item.guid)
        assertEquals(64, item.guid.length - "newsletter:".length)
        assertEquals(null, item.link)
        assertEquals(42L, item.published)
    }

    @Test
    fun blankSubjectGetsPlaceholder() {
        val item = mailToItem(mail(text = "x").copy(subject = "  "), 7L)
        assertEquals("(untitled newsletter)", item.title)
    }
}
