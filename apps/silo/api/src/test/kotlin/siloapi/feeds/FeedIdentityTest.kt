package siloapi.feeds

import kotlin.test.Test
import kotlin.test.assertEquals

class FeedIdentityTest {
    @Test
    fun `canonicalizes case whitespace default ports and trailing slash`() {
        assertEquals(
            "https://example.com/feed.xml",
            canonicalFeedUrl("  HTTPS://EXAMPLE.COM:443/feed.xml/  "),
        )
        assertEquals("http://example.com/feed", canonicalFeedUrl("http://example.com:80/feed/"))
        assertEquals("https://example.com", canonicalFeedUrl("https://EXAMPLE.COM"))
        assertEquals("https://example.com", canonicalFeedUrl("https://example.com/"))
    }

    @Test
    fun `keeps query and non-default port`() {
        assertEquals(
            "https://example.com:8443/feed?a=1&b=2",
            canonicalFeedUrl("https://example.com:8443/feed/?a=1&b=2"),
        )
        assertEquals("https://example.com/feed?Token=ABC", canonicalFeedUrl("https://EXAMPLE.COM/feed/?Token=ABC"))
    }

    @Test
    fun `falls back to trimmed value for invalid urls`() {
        assertEquals("not a url", canonicalFeedUrl("  not a url  "))
    }
}
