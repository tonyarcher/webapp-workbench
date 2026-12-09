package timesupapi.newsletter

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class NewsletterParseBranchTest {
    private fun base() = InboundMail(fromAddress = "a@b.c", subject = "S", textBody = "body text")

    @Test
    fun noBodyAtAllGivesNullContentAndSummary() {
        val item = mailToItem(base().copy(textBody = null), 5L)
        assertNull(item.content)
        assertNull(item.summary)
        assertNull(item.media)
    }

    @Test
    fun blankHtmlFallsBackToText() {
        val item = mailToItem(base().copy(htmlBody = "   "), 5L)
        assertTrue(item.content!!.contains("body text"), item.content)
    }

    @Test
    fun blankMessageIdUsesHashAndBlankAuthorIsNull() {
        val item = mailToItem(base().copy(messageId = "  ", fromName = null, fromAddress = ""), 5L)
        assertTrue(item.guid.startsWith("newsletter:"))
        assertNull(item.author)
    }

    @Test
    fun imageEdgeCases() {
        assertNullItemMedia(mailToItem(base().copy(htmlBody = "<p>no image</p>"), 5L))
        assertNullItemMedia(mailToItem(base().copy(htmlBody = "<img alt=\"x\">"), 5L))
        assertNullItemMedia(mailToItem(base().copy(htmlBody = "<img src=\"javascript:alert(1)\">"), 5L))
        assertNullItemMedia(mailToItem(base().copy(htmlBody = "<img src=\"https://x/y.png"), 5L))
        val good = mailToItem(base().copy(htmlBody = "<p>x</p><img src = \"https://x/y.png\">".replace(" = ", "=")), 5L)
        assertEquals("https://x/y.png", good.media)
    }

    private fun assertNullItemMedia(item: timesupapi.feeds.ParsedItem) {
        assertNull(item.media, item.guid)
    }

    @Test
    fun jsonBodyWithoutDateOrMessageId() {
        val mail = InboundMailBody(fromAddress = "a@b.c", subject = "Hi").toMail()
        assertNull(mail.dateEpochMs)
        assertNull(mail.messageId)
        val bad = InboundMailBody(date = "not a date").toMail()
        assertNull(bad.dateEpochMs)
    }
}
