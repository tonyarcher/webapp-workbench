package timesupapi.newsletter

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class MimeParseBranchTest {
    @Test
    fun headersOnlyNoBlankLineAndJunkLines() {
        val raw = """From: a@b.c
garbage line without colon
Subject: Only headers"""
        val mail = MimeParse.parse(raw)
        assertEquals("Only headers", mail.subject)
        assertEquals("", mail.textBody)
    }

    @Test
    fun leadingContinuationHasNoHeaderToExtend() {
        val mail = MimeParse.parse(
            """ orphan continuation
From: a@b.c

body""",
        )
        assertEquals("a@b.c", mail.fromAddress)
    }

    @Test
    fun multipartWithoutBoundaryFallsBackToBody() {
        val raw = """From: a@b.c
Content-Type: multipart/mixed

just the body"""
        val mail = MimeParse.parse(raw)
        assertTrue(mail.textBody!!.contains("just the body"), mail.textBody)
    }

    @Test
    fun outerHeadersWinOverPartHeaders() {
        val raw = """From: Outer <outer@x.io>
Subject: Outer subject
Message-ID: <outer@id>
Date: Mon, 01 Dec 2025 10:00:00 +0000
List-Unsubscribe: <https://example.com/u>
Content-Type: multipart/alternative; boundary=BB

--BB
Content-Type: text/plain
Subject: Inner subject
Message-ID: <inner@id>

inner body
--BB--"""
        val mail = MimeParse.parse(raw)
        assertEquals("outer@x.io", mail.fromAddress)
        assertEquals("Outer subject", mail.subject)
        assertEquals("outer@id", mail.messageId)
        assertEquals("https://example.com/u", mail.webUrl)
        assertEquals("inner body", mail.textBody!!.trim())
    }

    @Test
    fun firstTextAndHtmlPartsWin() {
        val mail = MimeParse.parse(firstWinsMail)
        assertEquals("first text", mail.textBody!!.trim())
        assertEquals("<p>first html</p>", mail.htmlBody!!.trim())
    }

    private val firstWinsMail = """From: a@b.c
Content-Type: multipart/mixed; boundary=BB

--BB
Content-Type: text/plain

first text
--BB
Content-Type: text/plain

second text
--BB
Content-Type: text/html

<p>first html</p>
--BB
Content-Type: text/html

<p>second html</p>
--BB
Content-Type: application/octet-stream

fallback ignored
--BB--"""

    @Test
    fun unknownTypeBecomesTextWhenNothingElse() {
        val raw = """From: a@b.c
Content-Type: application/x-custom

custom body"""
        val mail = MimeParse.parse(raw)
        assertEquals("custom body", mail.textBody!!.trim())
    }

    @Test
    fun charsetHeaderIsHonoredForQuotedPrintable() {
        val raw = """From: a@b.c
Content-Type: text/plain; charset=ISO-8859-1
Content-Transfer-Encoding: quoted-printable

caf=E9"""
        val mail = MimeParse.parse(raw)
        assertEquals("café", mail.textBody!!.trim())
    }

    @Test
    fun qpOddEqualsSignsStayLiteral() {
        val raw = """From: a@b.c
Content-Type: text/plain
Content-Transfer-Encoding: quoted-printable

a=xy ="""
        val mail = MimeParse.parse(raw)
        assertTrue(mail.textBody!!.contains("a=xy ="), mail.textBody)
    }

    @Test
    fun angleOnlyFromHasNoName() {
        val mail = MimeParse.parse("From: <only@addr.io>\n\nbody")
        assertEquals("only@addr.io", mail.fromAddress)
        assertNull(mail.fromName)
    }

    @Test
    fun badBase64YieldsEmptyBody() {
        val raw = """From: a@b.c
Content-Type: text/html
Content-Transfer-Encoding: base64

not!!base64!!"""
        val mail = MimeParse.parse(raw)
        assertEquals("", mail.htmlBody)
    }
}
