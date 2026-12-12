package timesupapi.youtube

import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.fetch.PageFetcher
import timesupapi.platform.ApiException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

private const val CHANNEL_ID = "UC12345678901234567890ab"
private const val CHANNEL_HTML = """<html><head><title>Alice Films - YouTube</title>
<meta property="og:title" content="Alice Films">
<meta property="og:image" content="https://yt3.example.com/avatar.jpg">
<link rel="canonical" href="https://www.youtube.com/@alicefilms">
<script>var ytInitialData = {"channelId":"UC12345678901234567890ab"};</script>"""
private const val CHANNEL_BY_ID_HTML = """<html><head><title>Bob Tech - YouTube</title>
<link rel="canonical" href="https://www.youtube.com/channel/UC12345678901234567890ab"></head>"""
private const val PLAYLIST_HTML = """<html><head><meta property="og:title" content="Cool Videos - YouTube"></head>"""

class YoutubeResolverTest {
    private val pages: PageFetcher = mock()
    private val resolver = YoutubeResolver(pages)

    @Test
    fun handleResolvesViaPageCanonicalAndJson() {
        whenever(pages.fetchHtml("https://www.youtube.com/@alicefilms")).thenReturn(CHANNEL_HTML)
        val source = resolver.resolve("@alicefilms")
        assertEquals("channel", source.kind)
        assertEquals(CHANNEL_ID, source.channelId)
        assertEquals("alicefilms", source.handle)
        assertEquals("Alice Films", source.title)
        assertEquals("https://www.youtube.com/channel/$CHANNEL_ID", source.pageUrl)
        assertEquals("https://yt3.example.com/avatar.jpg", source.avatarUrl)
    }

    @Test
    fun channelIdResolvesViaChannelPage() {
        whenever(pages.fetchHtml("https://www.youtube.com/channel/$CHANNEL_ID")).thenReturn(CHANNEL_BY_ID_HTML)
        val source = resolver.resolve(CHANNEL_ID)
        assertEquals(CHANNEL_ID, source.channelId)
        assertEquals("Bob Tech", source.title)
        assertNull(source.handle)
        assertNull(source.avatarUrl)
    }

    @Test
    fun playlistResolvesTitle() {
        whenever(pages.fetchHtml("https://www.youtube.com/playlist?list=PL1234567890123456")).thenReturn(PLAYLIST_HTML)
        val source = resolver.resolve("PL1234567890123456")
        assertEquals("playlist", source.kind)
        assertEquals("PL1234567890123456", source.playlistId)
        assertEquals("Cool Videos", source.title)
    }

    @Test
    fun missingChannelIsNotFound() {
        whenever(
            pages.fetchHtml("https://www.youtube.com/@ghosthandle"),
        ).thenReturn("<html><head><title>YouTube</title></head></html>")
        val err = assertFailsWith<ApiException> { resolver.resolve("@ghosthandle") }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun fetchFailureMapsToNotFound() {
        whenever(pages.fetchHtml("https://www.youtube.com/@alicefilms")).thenThrow(IllegalStateException("HTTP 500"))
        val err = assertFailsWith<ApiException> { resolver.resolve("@alicefilms") }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun extractChannelIdPrefersCanonicalLink() {
        val html = """<link rel="canonical" href="https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa">""" +
            """<script>{"channelId":"UCbbbbbbbbbbbbbbbbbbbbbb"}</script>"""
        assertEquals("UCaaaaaaaaaaaaaaaaaaaaaa", extractChannelId(html))
    }

    @Test
    fun playlistWithoutTitleFallsBackToWordPlaylist() {
        whenever(
            pages.fetchHtml("https://www.youtube.com/playlist?list=PL1234567890123456"),
        ).thenReturn("<html><head></head></html>")
        assertEquals("Playlist", resolver.resolve("PL1234567890123456").title)
    }

    @Test
    fun pageTitleFallsBackToChannelId() {
        assertEquals(CHANNEL_ID, pageTitle("<html></html>", CHANNEL_ID))
        assertEquals("UCx", pageTitle("<html><head><title>  - YouTube</title></head></html>", "UCx"))
    }

    @Test
    fun extractChannelIdAbsentIsNull() {
        assertNull(extractChannelId("<html></html>"))
    }

    @Test
    fun cappedTruncatesLongMessages() {
        assertEquals("a".repeat(120), capped("a".repeat(200)))
        assertEquals("short", capped("short"))
    }

    @Test
    fun illegalArgumentFromPageFetchMapsBadRequest() {
        whenever(pages.fetchHtml("https://www.youtube.com/@alicefilms")).thenThrow(IllegalArgumentException("bad url"))
        val err = assertFailsWith<ApiException> { resolver.resolve("@alicefilms") }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    @Test
    fun nullMessageFetchFailureUsesFallbackText() {
        whenever(
            pages.fetchHtml("https://www.youtube.com/@alicefilms"),
        ).thenThrow(IllegalStateException(null as String?))
        val err = assertFailsWith<ApiException> { resolver.resolve("@alicefilms") }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
        assertEquals("fetch failed", err.message)
    }

    @Test
    fun handleFromCanonicalLinkWhenChannelIdInput() {
        whenever(pages.fetchHtml("https://www.youtube.com/channel/$CHANNEL_ID")).thenReturn(CHANNEL_HTML)
        assertEquals("alicefilms", resolver.resolve(CHANNEL_ID).handle)
    }

    @Test
    fun metaContentBothAttributeOrders() {
        val a = """<meta property="og:title" content="First">"""
        val b = """<meta content="Second" property="og:title">"""
        assertEquals("First", metaContent(a, "og:title"))
        assertEquals("Second", metaContent(b, "og:title"))
        assertNull(metaContent("<html></html>", "og:title"))
    }
}
