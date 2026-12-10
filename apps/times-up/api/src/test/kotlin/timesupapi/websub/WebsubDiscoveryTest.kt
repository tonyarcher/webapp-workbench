package timesupapi.websub

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.ParsedFeed
import java.util.Optional
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull

class WebsubDiscoveryTest {
    private val rows: WebsubRepo = mock()
    private val discovery = WebsubDiscoveryService(rows)
    private val feedId = UUID.randomUUID()
    private val feed = FeedEntity(id = feedId, xmlUrl = "https://example.com/rss", title = "T")

    @Test
    fun createsDiscoveredRow() {
        whenever(rows.insertIfAbsent(any(), any(), any(), any(), any())).thenReturn(1)
        whenever(rows.findById(feedId)).thenReturn(Optional.of(stored("discovered", "ab".repeat(32))))
        val row = discovery.recordDiscovery(feed, parsed())
        assertNotNull(row)
        assertEquals("discovered", row.status)
        assertEquals("https://hub.example.com/push", row.hubUrl)
        assertEquals("https://example.com/feed.xml", row.topicUrl)
        assertEquals(WebsubDiscoveryService.SECRET_HEX_CHARS, row.secret.length)
    }

    @Test
    fun existingKeepsSecretAndStatus() {
        val existing = stored("active")
        whenever(rows.insertIfAbsent(any(), any(), any(), any(), any())).thenReturn(0)
        whenever(rows.findById(feedId)).thenReturn(Optional.of(existing))
        whenever(rows.save(any<WebsubEntity>())).thenAnswer { it.getArgument(0) }
        val row = discovery.recordDiscovery(feed, parsed())
        assertNotNull(row)
        assertEquals("active", row.status)
        assertEquals(existing.secret, row.secret)
    }

    @Test
    fun hubChangeUpdatesRow() {
        val existing = stored("active")
        whenever(rows.insertIfAbsent(any(), any(), any(), any(), any())).thenReturn(0)
        whenever(rows.findById(feedId)).thenReturn(Optional.of(existing))
        whenever(rows.save(any<WebsubEntity>())).thenAnswer { it.getArgument(0) }
        val row = discovery.recordDiscovery(feed, parsed("https://hub2.example.com/p"))
        assertNotNull(row)
        assertEquals("https://hub2.example.com/p", row.hubUrl)
        assertNotEquals("", row.secret)
    }

    @Test
    fun topicFallsBackToXmlUrl() {
        whenever(rows.insertIfAbsent(any(), any(), any(), any(), any())).thenReturn(1)
        whenever(rows.findById(feedId)).thenReturn(Optional.of(stored("discovered", "cd".repeat(32))))
        val noSelf = ParsedFeed("T", hubUrl = "https://hub.example.com/push", items = emptyList())
        discovery.recordDiscovery(feed, noSelf)
        val topic = org.mockito.kotlin.argumentCaptor<String>()
        verify(rows).insertIfAbsent(any(), any(), topic.capture(), any(), any())
        assertEquals(feed.xmlUrl, topic.firstValue)
    }

    @Test
    fun concurrentInsertLoserRefreshesExisting() {
        val existing = stored("discovered")
        whenever(rows.insertIfAbsent(any(), any(), any(), any(), any())).thenReturn(0)
        whenever(rows.findById(feedId)).thenReturn(Optional.of(existing))
        whenever(rows.save(any<WebsubEntity>())).thenAnswer { it.getArgument(0) }
        val row = discovery.recordDiscovery(feed, parsed("https://hub2.example.com/p"))
        assertNotNull(row)
        assertEquals(existing.secret, row.secret)
        assertEquals("https://hub2.example.com/p", row.hubUrl)
    }

    @Test
    fun hubGoneKeepsRow() {
        val existing = stored("active")
        whenever(rows.findById(feedId)).thenReturn(Optional.of(existing))
        val row = discovery.recordDiscovery(feed, ParsedFeed("T", items = emptyList()))
        assertEquals(existing, row)
        verify(rows, never()).save(any())
    }

    private fun parsed(hub: String = "https://hub.example.com/push"): ParsedFeed = ParsedFeed(
        title = "T",
        hubUrl = hub,
        selfUrl = "https://example.com/feed.xml",
        items = emptyList(),
    )

    private fun stored(status: String, secret: String = "0123456789abcdef".repeat(4)): WebsubEntity = WebsubEntity(
        feedId = feedId,
        hubUrl = "https://hub.example.com/push",
        topicUrl = "https://example.com/feed.xml",
        secret = secret,
        status = status,
    )
}
