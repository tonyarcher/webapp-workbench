package timesupapi.scrape

import org.jsoup.Jsoup
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val HFEED_BASE = "https://example.com/blog/"
private const val HFEED_HTML = """
    <html><body>
    <div class="h-feed">
      <span class="p-name">Alice's notes</span>
      <article class="h-entry">
        <a class="u-url" href="/blog/first">First post</a>
        <time class="dt-published" datetime="2026-11-01T10:00:00Z">Nov 1</time>
        <p class="p-summary">The first summary</p>
      </article>
      <article class="h-entry">
        <h2><a href="/blog/second">Second post</a></h2>
        <time class="dt-published">2026-10-01T09:00:00Z</time>
      </article>
      <article class="h-entry">
        <p>No link or name here</p>
      </article>
    </div>
    </body></html>
"""

class HFeedListExtractorTest {
    private val extractor = HFeedListExtractor()

    @Test
    fun confidenceTiers() {
        assertEquals(0f, extractor.confidence(Jsoup.parse("<p>none</p>", HFEED_BASE)))
        val one = """<div class="h-feed"><article class="h-entry"><a href="/a">A</a></article></div>"""
        assertEquals(0.6f, extractor.confidence(Jsoup.parse(one, HFEED_BASE)))
        assertEquals(0.85f, extractor.confidence(Jsoup.parse(HFEED_HTML, HFEED_BASE)))
    }

    @Test
    fun extractsNamesUrlsDatesSummaries() {
        val items = extractor.extract(Jsoup.parse(HFEED_HTML, HFEED_BASE), HFEED_BASE)
        assertEquals(2, items.size)
        assertEquals("First post", items[0].title)
        assertEquals("https://example.com/blog/first", items[0].url)
        assertEquals("The first summary", items[0].summary)
        assertTrue(items[0].published!! > 0)
        assertEquals("Second post", items[1].title)
        assertEquals("https://example.com/blog/second", items[1].url)
        assertTrue(items[1].published!! > 0)
        assertNull(items[1].summary)
    }

    @Test
    fun veryLongTitlesAreCapped() {
        val longTitle = "x".repeat(500)
        val html = """<div class="h-feed"><article class="h-entry">""" +
            """<a class="u-url" href="/a">$longTitle</a></article></div>"""
        val items = extractor.extract(Jsoup.parse(html, HFEED_BASE), HFEED_BASE)
        assertEquals(200, items[0].title.length)
    }

    @Test
    fun unparseableDateFallsBackToNull() {
        val html = """<div class="h-feed"><article class="h-entry">
            <a class="u-url" href="/a">A</a>
            <time class="dt-published" datetime="garbage">x</time></article></div>"""
        val items = extractor.extract(Jsoup.parse(html, HFEED_BASE), HFEED_BASE)
        assertNull(items[0].published)
    }

    @Test
    fun unextractableEntriesGiveNoConfidenceOrCandidate() {
        val html = """<div class="h-feed"><article class="h-entry"><p>No link</p></article>
            <article class="h-entry"><p>Still none</p></article></div>"""
        val doc = Jsoup.parse(html, HFEED_BASE)
        assertEquals(0f, extractor.confidence(doc))
        assertTrue(FeedDiscovery.candidates(doc, HFEED_BASE).none { it.type == "h-feed" })
    }

    @Test
    fun titleFallsBackToHeadingWhenLinkTextEmpty() {
        val html = """<div class="h-feed"><article class="h-entry">
            <h2>Heading Title</h2><a class="u-url" href="/a"></a></article></div>"""
        val items = extractor.extract(Jsoup.parse(html, HFEED_BASE), HFEED_BASE)
        assertEquals("Heading Title", items[0].title)
    }

    @Test
    fun emptyPNameFallsBackToLinkText() {
        val html = """<div class="h-feed"><article class="h-entry">
            <span class="p-name"></span><a class="u-url" href="/a">Link Title</a></article></div>"""
        val items = extractor.extract(Jsoup.parse(html, HFEED_BASE), HFEED_BASE)
        assertEquals("Link Title", items[0].title)
    }

    @Test
    fun pNameTitleWinsOverLinkText() {
        val html = """<div class="h-feed"><article class="h-entry">
            <span class="p-name">Named Title</span><a class="u-url" href="/a">Link Title</a></article></div>"""
        val items = extractor.extract(Jsoup.parse(html, HFEED_BASE), HFEED_BASE)
        assertEquals("Named Title", items[0].title)
    }

    @Test
    fun headingTitleWhenLinkTextEmptyAndNoPName() {
        val html = """<div class="h-feed"><article class="h-entry">
            <h3>Heading Only</h3><a class="u-url" href="/a"></a></article></div>"""
        val items = extractor.extract(Jsoup.parse(html, HFEED_BASE), HFEED_BASE)
        assertEquals("Heading Only", items[0].title)
    }

    @Test
    fun publishedFallsBackToTimeDatetime() {
        val html = """<div class="h-feed"><article class="h-entry">
            <a class="u-url" href="/a">A</a><time datetime="2026-10-01T09:00:00Z">Oct</time></article></div>"""
        val items = extractor.extract(Jsoup.parse(html, HFEED_BASE), HFEED_BASE)
        assertTrue(items[0].published!! > 0)
    }

    @Test
    fun registeredAsStrategyForPolling() {
        val doc = Jsoup.parse(HFEED_HTML, HFEED_BASE)
        assertEquals("h-feed", ScrapeExtraction.best(doc, "strategy:h-feed").id)
        assertEquals("h-feed", ScrapeExtraction.best(doc, null).id)
    }
}
