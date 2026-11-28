package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.feeds.FeedJson
import timesupapi.feeds.OpmlImportResult
import timesupapi.feeds.OpmlImportService
import timesupapi.platform.ApiException
import timesupapi.poller.FeedPoller
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ApprovalServiceTest {
    private val sources: SourceService = mock()
    private val opml: OpmlImportService = mock()
    private val poller: FeedPoller = mock()
    private val userId = UUID.randomUUID()
    private val sourceId = UUID.randomUUID()
    private val feedId = UUID.randomUUID()

    private fun service(): ApprovalService = ApprovalService(sources, opml, poller)

    @Test
    fun `approval imports through OPML links source and queues poller`() {
        val source = source()
        whenever(sources.get(userId, sourceId)).thenReturn(source)
        whenever(opml.run(any(), any())).thenReturn(importResult())
        whenever(sources.linkFeed(userId, sourceId, feedId, "reuters.com", 0.8)).thenReturn(source)

        val result = service().approve(
            userId,
            sourceId,
            "https://reuters.com/feed",
            "Reuters",
            "News",
            "approve",
        )

        assertEquals(feedId.toString(), result.feedId)
        val xml = argumentCaptor<String>()
        verify(opml).run(any(), xml.capture())
        assertTrue(xml.firstValue.contains("https://reuters.com/feed"))
        assertTrue(xml.firstValue.contains("News"))
        verify(sources).linkFeed(userId, sourceId, feedId, "reuters.com", 0.8)
        verify(poller).queue(listOf(feedId))
    }

    private fun source() = SourceEntity(
        id = sourceId,
        userId = userId,
        label = "Reuters",
        key = "reuters",
        host = "reuters.com",
        resolved = true,
        confidence = 0.7,
    )

    private fun importResult() = OpmlImportResult(
        addedFeeds = 1,
        addedFolders = 1,
        subscribedFeeds = 1,
        feeds = listOf(
            FeedJson(
                id = feedId.toString(),
                title = "Reuters",
                url = "https://reuters.com/feed",
                folderIds = emptyList(),
                unread = 0,
                addedAt = 0,
            ),
        ),
    )

    @Test
    fun `wrong confirm token is rejected before import`() {
        assertThrows<ApiException> {
            service().approve(userId, sourceId, "https://reuters.com/feed", "Reuters", "", "yes")
        }
        verify(opml, never()).run(any(), any())
    }

    @Test
    fun `feed host must match resolved source`() {
        whenever(sources.get(userId, sourceId)).thenReturn(
            SourceEntity(
                id = sourceId,
                userId = userId,
                label = "Reuters",
                key = "reuters",
                host = "reuters.com",
                resolved = true,
            ),
        )

        assertThrows<ApiException> {
            service().approve(userId, sourceId, "https://example.com/feed", "Reuters", "", "approve")
        }
        verify(opml, never()).run(any(), any())
    }
}
