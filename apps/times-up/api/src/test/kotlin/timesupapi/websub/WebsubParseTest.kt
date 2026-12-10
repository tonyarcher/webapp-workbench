package timesupapi.websub

import timesupapi.feeds.parseFeedJson
import timesupapi.feeds.parseFeedXml
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class WebsubParseTest {
    @Test
    fun atomHubAndSelfLinks() {
        val xml = atomWithLinks(
            """<link rel="hub" href="https://hub.example.com/push"/>""" +
                """<link rel="self" href="https://example.com/feed.xml"/>""" +
                """<link rel="alternate" href="https://example.com/"/>""",
        )
        val feed = parseFeedXml(xml, 0L)
        assertEquals("https://hub.example.com/push", feed.hubUrl)
        assertEquals("https://example.com/feed.xml", feed.selfUrl)
        assertEquals("https://example.com/", feed.siteUrl)
    }

    @Test
    fun atomIgnoresUnsafeHub() {
        val xml = atomWithLinks("""<link rel="hub" href="javascript:evil()"/>""")
        val feed = parseFeedXml(xml, 0L)
        assertNull(feed.hubUrl)
        assertNull(feed.selfUrl)
    }

    @Test
    fun rssAtomLinkHubAndSelf() {
        val xml = """<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">""" +
            """<channel><title>T</title><link>https://example.com/</link>""" +
            """<atom:link rel="hub" href="https://hub.example.com/push"/>""" +
            """<atom:link rel="self" href="https://example.com/rss.xml"/>""" +
            """<item><title>i</title><guid>g</guid></item></channel></rss>"""
        val feed = parseFeedXml(xml, 0L)
        assertEquals("https://hub.example.com/push", feed.hubUrl)
        assertEquals("https://example.com/rss.xml", feed.selfUrl)
        assertEquals("https://example.com/", feed.siteUrl)
    }

    @Test
    fun jsonFeedHasNoHub() {
        val json = """{"version":"https://jsonfeed.org/version/1.1","title":"J","items":[]}"""
        val feed = parseFeedJson(json, 0L)
        assertNull(feed.hubUrl)
        assertNull(feed.selfUrl)
    }

    @Test
    fun rssIgnoresUnsafeHub() {
        val xml = """<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">""" +
            """<channel><title>T</title>""" +
            """<atom:link rel="hub" href="javascript:evil()"/>""" +
            """<item><title>i</title><guid>g</guid></item></channel></rss>"""
        val feed = parseFeedXml(xml, 0L)
        assertNull(feed.hubUrl)
        assertNull(feed.selfUrl)
    }

    @Test
    fun missingLinksAreNull() {
        val xml = atomWithLinks("")
        val feed = parseFeedXml(xml, 0L)
        assertNull(feed.hubUrl)
        assertNull(feed.selfUrl)
    }

    private fun atomWithLinks(links: String): String =
        """<feed xmlns="http://www.w3.org/2005/Atom"><title>T</title>""" + links +
            """<entry><id>e1</id><title>i</title><updated>2026-01-01T00:00:00Z</updated></entry></feed>"""
}
