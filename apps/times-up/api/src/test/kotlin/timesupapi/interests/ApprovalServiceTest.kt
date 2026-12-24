package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.articles.ArticlePickRepo
import timesupapi.articles.ArticleStateRepo
import timesupapi.boards.SavedSearchEntity
import timesupapi.boards.SavedSearchRepo
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.ingest.IngestSync
import timesupapi.platform.ApiException
import timesupapi.poller.FeedPoller
import timesupapi.storage.ArticleBodyRepo
import timesupapi.storage.BodyObjectClient
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ApprovalServiceTest {
    private val sources: SourceService = mock()
    private val feeds: FeedRepo = mock()
    private val sync: IngestSync = mock()
    private val poller: FeedPoller = mock()
    private val approvals: SourceApprovalRepo = mock()
    private val articles: ArticlePickRepo = mock()
    private val states: ArticleStateRepo = mock()
    private val bodies: ArticleBodyRepo = mock()
    private val bodyObjects: BodyObjectClient = mock()
    private val savedSearches: SavedSearchRepo = mock()
    private val userId = UUID.randomUUID()
    private val sourceId = UUID.randomUUID()
    private val feedId = UUID.randomUUID()
    private val approvalId = UUID.randomUUID()
    private val now = Instant.parse("2026-11-28T12:00:00Z")

    private fun service(): ApprovalService = ApprovalService(
        sources,
        feeds,
        sync,
        poller,
        approvals,
        articles,
        states,
        bodies,
        bodyObjects,
        savedSearches,
    ).also { it.clock = Clock.fixed(now, ZoneOffset.UTC) }

    @Test
    fun `preview reports creation without writes`() {
        whenever(sources.get(userId, sourceId)).thenReturn(source())
        whenever(feeds.findByXmlUrl("https://reuters.com/feed")).thenReturn(null)

        val preview = service().preview(userId, sourceId, "https://reuters.com/feed", "Reuters")

        assertTrue(preview.wouldCreate)
        assertEquals("approve", preview.confirmToken)
        verify(feeds, never()).save(any<FeedEntity>())
        verify(approvals, never()).save(any<SourceApprovalEntity>())
    }

    @Test
    fun `approval creates a background feed and records undo window`() {
        whenever(sources.get(userId, sourceId)).thenReturn(source())
        whenever(feeds.findByXmlUrl("https://reuters.com/feed")).thenReturn(null)
        whenever(feeds.save(any<FeedEntity>())).thenAnswer {
            it.getArgument<FeedEntity>(0).apply { id = feedId }
        }
        whenever(sources.linkFeed(userId, sourceId, feedId, "reuters.com", 0.8)).thenReturn(source())
        whenever(approvals.save(any<SourceApprovalEntity>())).thenAnswer {
            it.getArgument<SourceApprovalEntity>(0).apply { id = approvalId }
        }

        val result = service().approve(userId, sourceId, "https://reuters.com/feed", "Reuters", "approve")

        assertEquals(feedId.toString(), result.feedId)
        assertEquals(approvalId.toString(), result.approvalId)
        assertEquals(now.plus(Duration.ofMinutes(10)).toEpochMilli(), result.undoUntil)
        val saved = argumentCaptor<FeedEntity>()
        verify(feeds).save(saved.capture())
        assertEquals("https://reuters.com/feed", saved.firstValue.xmlUrl)
        verify(sync).ensureRow(feedId)
        verify(poller).queue(listOf(feedId))
    }

    @Test
    fun `undo removes only a newly created feed without reading state`() {
        whenever(approvals.findByUserIdAndId(userId, approvalId)).thenReturn(approval(created = true))
        whenever(articles.findIdsByFeedId(feedId)).thenReturn(listOf("a1"))
        whenever(states.countByArticleIdIn(listOf("a1"))).thenReturn(0)
        whenever(bodies.findStorageKeysByArticleIds(listOf("a1"))).thenReturn(listOf("body-key"))
        whenever(bodies.countByStorageKey("body-key")).thenReturn(0)
        val row = SavedSearchEntity(id = UUID.randomUUID(), userId = userId, scopeKind = "feed", scopeId = feedId)
        whenever(savedSearches.findByScopeKindAndScopeId("feed", feedId)).thenReturn(listOf(row))

        assertTrue(service().undo(userId, approvalId))

        verify(sources).unlinkFeed(userId, sourceId, feedId)
        verify(feeds).deleteById(feedId)
        verify(savedSearches).saveAll(listOf(row))
        assertEquals("all", row.scopeKind)
        assertEquals(null, row.scopeId)
        verify(bodyObjects).delete("body-key")
    }

    @Test
    fun `undo keeps pre-existing feeds and feeds with reading state`() {
        whenever(approvals.findByUserIdAndId(userId, approvalId)).thenReturn(approval(created = false))
        assertThrows<ApiException> { service().undo(userId, approvalId) }
        verify(feeds, never()).deleteById(any())

        whenever(approvals.findByUserIdAndId(userId, approvalId)).thenReturn(approval(created = true))
        whenever(articles.findIdsByFeedId(feedId)).thenReturn(listOf("a1"))
        whenever(states.countByArticleIdIn(listOf("a1"))).thenReturn(1)
        assertThrows<ApiException> { service().undo(userId, approvalId) }
        verify(feeds, never()).deleteById(any())
    }

    @Test
    fun `wrong confirm token is rejected before feed creation`() {
        assertThrows<ApiException> {
            service().approve(userId, sourceId, "https://reuters.com/feed", "Reuters", "yes")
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

    private fun approval(created: Boolean) = SourceApprovalEntity(
        id = approvalId,
        userId = userId,
        sourceId = sourceId,
        feedId = feedId,
        feedUrl = "https://reuters.com/feed",
        created = created,
        approvedAt = now,
    )
}
