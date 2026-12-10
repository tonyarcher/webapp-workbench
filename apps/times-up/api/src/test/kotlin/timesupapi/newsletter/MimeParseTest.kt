package timesupapi.newsletter

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class MimeParseTest {
    @Test
    fun singlePartText() {
        val raw = """From: Alice <alice@substack.com>
Subject: Hello
Message-ID: <m1@substack.com>

Body text here."""
        val mail = MimeParse.parse(raw)
        assertEquals("alice@substack.com", mail.fromAddress)
        assertEquals("Alice", mail.fromName)
        assertEquals("Hello", mail.subject)
        assertEquals("m1@substack.com", mail.messageId)
        assertEquals("Body text here.", mail.textBody?.trim())
    }

    @Test
    fun multipartAlternativeDecodesBase64Html() {
        val html64 = java.util.Base64.getEncoder().encodeToString("<p>Rich <b>body</b></p>".toByteArray()).let {
            chunked(it)
        }
        val raw = """From: bob@x.io
Subject: Multi
Content-Type: multipart/alternative; boundary=BB

--BB
Content-Type: text/plain

Plain version
--BB
Content-Type: text/html
Content-Transfer-Encoding: base64

$html64
--BB--
"""
        val mail = MimeParse.parse(raw)
        assertEquals("Plain version", mail.textBody?.trim())
        assertEquals("<p>Rich <b>body</b></p>", mail.htmlBody?.trim())
    }

    private fun chunked(b64: String): String = b64.chunked(16).joinToString("\n")

    @Test
    fun quotedPrintableSoftBreaksJoin() {
        val raw = """From: a@b.c
Subject: QP
Content-Type: text/plain
Content-Transfer-Encoding: quoted-printable

hel=
lo =C3=A9
"""
        val mail = MimeParse.parse(raw)
        assertTrue(mail.textBody!!.contains("hello é"), "got: ${mail.textBody}")
    }

    @Test
    fun foldedSubjectAndDateAndUnsubscribeLink() {
        val raw = """From: a@b.c
Subject: Long
 subject continues
Date: Mon, 01 Dec 2025 10:00:00 +0000
List-Unsubscribe: <mailto:x@y>, <https://example.com/unsub>

body"""
        val mail = MimeParse.parse(raw)
        assertEquals("Long subject continues", mail.subject)
        assertNotNull(mail.dateEpochMs)
        assertEquals("https://example.com/unsub", mail.webUrl)
    }
}
