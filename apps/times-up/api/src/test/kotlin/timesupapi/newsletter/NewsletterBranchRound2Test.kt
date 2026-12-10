package timesupapi.newsletter

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class NewsletterBranchRound2Test {
    @Test
    fun emptyStringBodiesAndGuidWithoutMessageId() {
        val mail = InboundMail(fromAddress = "a@b.c", subject = "S", textBody = "", htmlBody = "")
        val item = mailToItem(mail, 9L)
        assertNull(item.content)
        assertNull(item.summary)
        assertTrue(item.guid.startsWith("newsletter:"))
    }

    @Test
    fun imgTagWithoutAnyQuoteIsIgnored() {
        val mail = InboundMail(fromAddress = "a@b.c", subject = "S", htmlBody = "<img src=")
        assertNull(mailToItem(mail, 9L).media)
    }

    @Test
    fun headersOnlyColonFirstLineIgnored() {
        val mail = MimeParse.parse(
            """:orphan
From: a@b.c

body""",
        )
        assertEquals("a@b.c", mail.fromAddress)
    }

    @Test
    fun multipartBoundaryWithNoParts() {
        val raw = """From: a@b.c
Content-Type: multipart/mixed; boundary=BB

no parts at all"""
        val mail = MimeParse.parse(raw)
        assertNull(mail.htmlBody)
    }

    @Test
    fun innerDateDoesNotOverrideOuter() {
        val raw = """From: a@b.c
Date: Mon, 01 Dec 2025 10:00:00 +0000
Content-Type: multipart/alternative; boundary=BB

--BB
Content-Type: text/plain
Date: Tue, 02 Dec 2025 10:00:00 +0000

body
--BB--"""
        val mail = MimeParse.parse(raw)
        assertEquals(1764583200000L, mail.dateEpochMs)
    }

    @Test
    fun blankUnknownBodyStaysNull() {
        val raw = """From: a@b.c
Content-Type: application/x-custom

   """
        val mail = MimeParse.parse(raw)
        assertNull(mail.textBody)
    }

    @Test
    fun emptyPartBetweenBoundariesSkipped() {
        val raw = """From: a@b.c
Content-Type: multipart/mixed; boundary=BB

--BB

--BB
Content-Type: text/plain

real body
--BB--"""
        val mail = MimeParse.parse(raw)
        assertEquals("real body", mail.textBody!!.trim())
    }

    @Test
    fun guidMessageIdIsTrimmed() {
        val mail = InboundMail(fromAddress = "a@b.c", subject = "S", messageId = "  spaced@id  ", textBody = "b")
        assertEquals("newsletter:spaced@id", mailToItem(mail, 1L).guid)
    }

    @Test
    fun innerUnsubscribeDoesNotOverrideOuter() {
        val raw = """From: a@b.c
List-Unsubscribe: <https://example.com/outer>
Content-Type: multipart/alternative; boundary=BB

--BB
Content-Type: text/plain
List-Unsubscribe: <https://example.com/inner>

body
--BB--"""
        assertEquals("https://example.com/outer", MimeParse.parse(raw).webUrl)
    }

    @Test
    fun blankContentTypeHeaderValueIsPlainText() {
        val mail = MimeParse.parse(
            """From: a@b.c
Content-Type: ; charset=utf-8

plain body""",
        )
        assertEquals("plain body", mail.textBody!!.trim())
    }

    @Test
    fun emptyContentTypeValueIsPlainText() {
        val mail = MimeParse.parse(
            """From: a@b.c
Content-Type:

plain body""",
        )
        assertEquals("plain body", mail.textBody!!.trim())
    }

    @Test
    fun fromWithUnclosedAngleUsesWholeString() {
        val mail = MimeParse.parse("From: Alice <alice@x.io\n\nbody")
        assertEquals("Alice <alice@x.io", mail.fromAddress)
        assertNull(mail.fromName)
    }
}
