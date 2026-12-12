package timesupapi.feeds

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class FirstImageBranchTest {
    @Test
    fun nullEmptyAndNoImage() {
        assertNull(firstImageUrl(null))
        assertNull(firstImageUrl(""))
        assertNull(firstImageUrl("<p>text only</p>"))
    }

    @Test
    fun dataSrcWinsOverSrc() {
        val html = """<img src="https://x/plain.jpg" data-src="https://x/lazy.jpg">"""
        assertEquals("https://x/lazy.jpg", firstImageUrl(html))
    }

    @Test
    fun srcsetPicksWidestCandidate() {
        val html = "<img srcset=\"https://x/small.jpg 480w, https://x/big.jpg 1200w\">"
        assertEquals("https://x/big.jpg", firstImageUrl(html))
    }

    @Test
    fun srcsetDensityFallbackAndEmptyParts() {
        val html = "<img srcset=\", https://x/a.jpg 2x, https://x/b.jpg\">"
        assertEquals("https://x/a.jpg", firstImageUrl(html))
        assertNull(firstImageUrl("<img srcset=\", ,\">"))
    }

    @Test
    fun sourceSrcsetAndVideoPoster() {
        assertEquals("https://x/s.jpg", firstImageUrl("<source srcset=\"https://x/s.jpg 800w\">"))
        assertEquals("https://x/p.jpg", firstImageUrl("<video poster=\"https://x/p.jpg\"></video>"))
    }

    @Test
    fun protocolRelativeAndRelativeResolution() {
        assertEquals("https://x/a.jpg", firstImageUrl("<img src=\"//x/a.jpg\">"))
        assertEquals(
            "https://cdn.example.com/a.jpg",
            firstImageUrl("<img src=\"/a.jpg\">", "https://cdn.example.com/news/"),
        )
        assertNull(firstImageUrl("<img src=\"/a.jpg\">"))
        assertNull(firstImageUrl("<img src=\"relative.jpg\">", "not a uri :::"))
    }

    @Test
    fun blankAndUnsafeCandidatesRejected() {
        assertNull(firstImageUrl("<img src=\"   \">"))
        assertNull(firstImageUrl("<img src=\"javascript:alert(1)\">"))
    }
}
