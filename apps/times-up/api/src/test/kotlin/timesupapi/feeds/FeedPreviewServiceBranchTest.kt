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

class FeedPreviewServiceBranchTest {
    private val fetcher: FeedFetcher = mock()
    private val service = FeedPreviewService(fetcher)

    @Test
    fun nullUrlBecomesBadRequest() {
        val err = assertThrows<ApiException> { service.preview(null) }
        assertEquals(400, err.status.value())
    }

    @Test
    fun fetchThrowBecomesBadRequest() {
        whenever(fetcher.fetch(any(), anyOrNull(), anyOrNull())).thenThrow(RuntimeException("down"))
        val err = assertThrows<ApiException> { service.preview("https://example.com/feed") }
        assertEquals(400, err.status.value())
    }

    @Test
    fun nonSuccessStatusBecomesBadRequest() {
        whenever(fetcher.fetch(any(), anyOrNull(), anyOrNull())).thenReturn(FetchResult(500, "x"))
        val err = assertThrows<ApiException> { service.preview("https://example.com/feed") }
        assertEquals(400, err.status.value())
    }

    @Test
    fun blankAndNullBodyBecomesBadRequest() {
        whenever(fetcher.fetch(any(), anyOrNull(), anyOrNull())).thenReturn(FetchResult(200, "   "))
        val blank = assertThrows<ApiException> { service.preview("https://example.com/feed") }
        assertEquals(400, blank.status.value())
        whenever(fetcher.fetch(any(), anyOrNull(), anyOrNull())).thenReturn(FetchResult(200, null))
        val nullBody = assertThrows<ApiException> { service.preview("https://example.com/feed") }
        assertEquals(400, nullBody.status.value())
    }

    @Test
    fun equalTimestampsGiveNullInterval() {
        whenever(fetcher.fetch(any(), anyOrNull(), anyOrNull())).thenReturn(
            FetchResult(200, rss("B", "2025-01-02", "B", "2025-01-02")),
        )
        val preview = service.preview("https://example.com/feed")
        assertNull(preview.averageIntervalHours)
    }

    @Test
    fun blankTitleUsesParserDefault() {
        val xml = rss("A", "2025-01-01", "B", "2025-01-02").replace("<title>T</title>", "<title>   </title>")
        whenever(fetcher.fetch(any(), anyOrNull(), anyOrNull())).thenReturn(FetchResult(200, xml))
        val preview = service.preview("https://example.com/feed")
        assertEquals("Untitled feed", preview.title)
        assertNull(preview.siteUrl)
    }

    private fun rss(t1: String, d1: String, t2: String, d2: String): String = """
        <?xml version="1.0"?><rss version="2.0"><channel><title>T</title>
        <item><title>$t1</title><pubDate>$d1</pubDate></item>
        <item><title>$t2</title><pubDate>$d2</pubDate></item>
        </channel></rss>
    """.trimIndent()
}
