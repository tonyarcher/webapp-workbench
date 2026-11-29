package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.ingest.IngestSync
import timesupapi.platform.ApiException
import timesupapi.poller.FeedPoller
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ApprovalServiceTest {
    private val sources: SourceService = mock()
    private val feeds: FeedRepo = mock()
    private val sync: IngestSync = mock()
    private val poller: FeedPoller = mock()
    private val userId = UUID.randomUUID()
    private val sourceId = UUID.randomUUID()
    private val feedId = UUID.randomUUID()

    private fun service(): ApprovalService = ApprovalService(sources, feeds, sync, poller)

    @Test
    fun `approval creates a background feed without a subscription`() {
        val source = source()
        whenever(sources.get(userId, sourceId)).thenReturn(source)
        whenever(feeds.findByXmlUrl("https://reuters.com/feed")).thenReturn(null)
        whenever(feeds.save(any<FeedEntity>())).thenAnswer {
            it.getArgument<FeedEntity>(0).apply { id = feedId }
        }
        whenever(sources.linkFeed(userId, sourceId, feedId, "reuters.com", 0.8)).thenReturn(source)

        val result = service().approve(userId, sourceId, "https://reuters.com/feed", "Reuters", "approve")

        assertEquals(feedId.toString(), result.feedId)
        assertTrue(result.created)
        val saved = argumentCaptor<FeedEntity>()
        verify(feeds).save(saved.capture())
        assertEquals("https://reuters.com/feed", saved.firstValue.xmlUrl)
        verify(sync).ensureRow(feedId)
        verify(sources).linkFeed(userId, sourceId, feedId, "reuters.com", 0.8)
        verify(poller).queue(listOf(feedId))
    }

    @Test
    fun `wrong confirm token is rejected before feed creation`() {
        assertThrows<ApiException> {
            service().approve(userId, sourceId, "https://reuters.com/feed", "Reuters", "yes")
        }
        verify(feeds, never()).save(any<FeedEntity>())
    }

    @Test
    fun `feed host must match resolved source`() {
        whenever(sources.get(userId, sourceId)).thenReturn(source())

        assertThrows<ApiException> {
            service().approve(userId, sourceId, "https://example.com/feed", "Reuters", "approve")
        }
        verify(feeds, never()).save(any<FeedEntity>())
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
}
