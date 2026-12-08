package timesupapi.platform

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class LinkSafetyTest {
    @Test
    fun safeUrlGoldens() {
        assertEquals("https://example.com/a", PlatformLinkSafety.safeUrl("https://example.com/a"))
        assertEquals("http://example.com/a", PlatformLinkSafety.safeUrl("http://example.com/a"))
        assertNull(PlatformLinkSafety.safeUrl("javascript:alert(1)"))
        assertNull(PlatformLinkSafety.safeUrl("data:text/html,x"))
        assertNull(PlatformLinkSafety.safeUrl("//example.com/x"))
        assertNull(PlatformLinkSafety.safeUrl("/relative/path"))
        assertNull(PlatformLinkSafety.safeUrl(""))
        assertNull(PlatformLinkSafety.safeUrl(null))
    }

    @Test
    fun domainGoldens() {
        assertEquals("example.com", PlatformLinkSafety.domain("https://www.example.com/a"))
        assertEquals("", PlatformLinkSafety.domain("not a url"))
        assertEquals("", PlatformLinkSafety.domain(null))
    }

    @Test
    fun stripAndSanitizeGoldens() {
        assertEquals("hi there", PlatformLinkSafety.strip("<p>hi</p> there"))
        assertEquals("", PlatformLinkSafety.strip(null))
        val out = PlatformLinkSafety.sanitize("<p>ok</p><script>bad()</script>")
        assertTrue(out.contains("ok"))
        assertTrue(!out.contains("script"))
    }
}
