package timesupapi.feeds

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.any
import org.mockito.kotlin.anyOrNull
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import timesupapi.fetch.FeedFetcher
import timesupapi.fetch.FetchResult
import timesupapi.platform.ApiException

class FeedPreviewServiceTest {
    private val fetcher: FeedFetcher = mock()
    private val service = FeedPreviewService(fetcher)

    @Test
    fun previewReturnsQualitySignals() {
        val xml = """<?xml version="1.0"?><rss version="2.0"><channel>
            <title>Example</title><link>https://example.com</link>
            <item><title>A</title><pubDate>Wed, 01 Jan 2025 00:00:00 GMT</pubDate><link>https://example.com/a</link></item>
            <item><title>B</title><pubDate>Thu, 02 Jan 2025 00:00:00 GMT</pubDate><link>https://example.com/b</link></item>
        </channel></rss>"""
        whenever(fetcher.fetch(any(), anyOrNull(), anyOrNull())).thenReturn(FetchResult(200, xml))
        val preview = service.preview("https://example.com/feed")
        assertEquals("Example", preview.title)
        assertEquals(2, preview.itemCount)
        assertEquals("B", preview.recentItems.first().title)
        assertEquals(24, preview.averageIntervalHours)
    }

    @Test
    fun rejectsInvalidUrl() {
        val err = assertThrows<ApiException> { service.preview("ftp://bad") }
        assertEquals(400, err.status.value())
    }

    @Test
    fun rejectsUnparseableFeed() {
        whenever(fetcher.fetch(any(), anyOrNull(), anyOrNull())).thenReturn(FetchResult(200, "<html>nope</html>"))
        val err = assertThrows<ApiException> { service.preview("https://example.com/feed") }
        assertEquals(400, err.status.value())
    }

    @Test
    fun averageIntervalNullForSingleItem() {
        val xml = """<?xml version="1.0"?><rss version="2.0"><channel><title>One</title>
            <item><title>A</title><pubDate>Wed, 01 Jan 2025 00:00:00 GMT</pubDate></item>
        </channel></rss>"""
        whenever(fetcher.fetch(any(), anyOrNull(), anyOrNull())).thenReturn(FetchResult(200, xml))
        val preview = service.preview("https://example.com/feed")
        assertNull(preview.averageIntervalHours)
    }
}
