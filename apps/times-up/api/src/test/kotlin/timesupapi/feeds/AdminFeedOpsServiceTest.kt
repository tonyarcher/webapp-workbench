package timesupapi.feeds

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.anyOrNull
import org.mockito.kotlin.doReturn
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.data.domain.Pageable
import timesupapi.boards.SavedSearchEntity
import timesupapi.boards.SavedSearchRepo
import timesupapi.platform.ApiException
import timesupapi.policy.AuditService
import timesupapi.poller.FeedPoller
import java.time.Instant
import java.util.Optional
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

@ExtendWith(MockitoExtension::class)
class AdminFeedOpsServiceTest {
    @Mock
    lateinit var feeds: FeedRepo

    @Mock
    lateinit var syncRows: FeedSyncRepo

    @Mock
    lateinit var subs: SubscriptionRepo

    @Mock
    lateinit var audit: AuditService

    private val poller: FeedPoller = mock()
    private val savedSearches: SavedSearchRepo = mock()
    private val service by lazy { AdminFeedOpsService(feeds, syncRows, subs, poller, audit, mock(), savedSearches) }
    private val userId = UUID.randomUUID()
    private val feedId: UUID = UUID.randomUUID()

    private fun feed() = FeedEntity(id = feedId, xmlUrl = "https://user:secret@example.com/feed.xml", title = "Reuters")

    @Test
    fun opsRowProjectsValidatorsCountsAndHostOnly() {
        val sync = FeedSyncEntity(feedId = feedId, etag = "\"abc\"", lastModified = null, consecutiveFailures = 3)
        whenever(feeds.findAllById(listOf(feedId))).thenReturn(listOf(feed()))
        whenever(syncRows.findAllById(listOf(feedId))).thenReturn(listOf(sync))
        val count: FeedRepo.FeedArticleCount = mock {
            on { feedId } doReturn feedId
            on { articleCount } doReturn 42L
        }
        whenever(feeds.articleCounts(listOf(feedId))).thenReturn(listOf(count))

        val row = service.listOps(listOf(feedId)).single()

        assertTrue(row.hasEtag)
        assertFalse(row.hasLastModified)
        assertEquals(42L, row.articleCount)
        assertEquals("example.com", row.host)
        assertFalse(row.paused)
        assertEquals(3, row.consecutiveFailures)
    }

    @Test
    fun pauseUnknownFeedIs404() {
        whenever(feeds.findById(feedId)).thenReturn(Optional.empty())
        assertFailsWith<ApiException> { service.setPaused(userId, feedId, true) }
    }

    @Test
    fun pauseCreatesSyncRowAndAudits() {
        whenever(feeds.findById(feedId)).thenReturn(Optional.of(feed()))
        whenever(syncRows.findById(feedId)).thenReturn(Optional.empty())
        whenever(syncRows.save(any<FeedSyncEntity>())).thenAnswer { it.getArgument<FeedSyncEntity>(0) }

        service.setPaused(userId, feedId, true)

        verify(audit).record(eq(userId), eq("admin.feeds.pause"), eq("feed=$feedId"))
    }

    @Test
    fun refetchQueuesPollerAndAudits() {
        whenever(feeds.findById(feedId)).thenReturn(Optional.of(feed()))

        service.refetch(userId, feedId)

        verify(poller).queue(eq(listOf(feedId)), anyOrNull())
        verify(audit).record(eq(userId), eq("admin.feeds.refetch"), eq("feed=$feedId"))
    }

    @Test
    fun movedAcceptRewritesUrlAndClearsSyncState() {
        val feed = feed()
        val sync = FeedSyncEntity(feedId = feedId, etag = "e", movedToUrl = "https://example.com/new.xml")
        whenever(feeds.findById(feedId)).thenReturn(Optional.of(feed))
        whenever(syncRows.findById(feedId)).thenReturn(Optional.of(sync))

        service.acceptMoved(userId, feedId)

        assertEquals("https://example.com/new.xml", feed.xmlUrl)
        assertEquals(null, sync.movedToUrl)
        assertEquals(null, sync.etag)
        verify(audit).record(eq(userId), eq("admin.feeds.movedAccept"), eq("feed=$feedId"))
    }

    @Test
    fun movedSkipClearsOnlyTheMovedUrl() {
        val feed = feed()
        val sync = FeedSyncEntity(feedId = feedId, etag = "e", movedToUrl = "https://example.com/new.xml")
        whenever(feeds.findById(feedId)).thenReturn(Optional.of(feed))
        whenever(syncRows.findById(feedId)).thenReturn(Optional.of(sync))

        service.skipMoved(userId, feedId)

        assertEquals("https://user:secret@example.com/feed.xml", feed.xmlUrl)
        assertEquals(null, sync.movedToUrl)
        assertEquals("e", sync.etag)
    }

    @Test
    fun bulkRemovePreviewCountsAndTokenGatesApply() {
        val other = UUID.randomUUID()
        whenever(
            feeds.findAllById(any<List<UUID>>()),
        ).thenReturn(listOf(feed(), FeedEntity(id = other, xmlUrl = "https://b.example/x", title = "B")))
        whenever(subs.countByFeedId(feedId)).thenReturn(2L)
        whenever(subs.countByFeedId(other)).thenReturn(1L)

        val preview = service.previewBulkRemove(listOf(feedId, other))

        assertEquals(2, preview.feedCount)
        assertEquals(3L, preview.subscriptionCount)
        assertFailsWith<ApiException> { service.applyBulkRemove(userId, listOf(feedId, other), "wrong-token") }
        verify(feeds, never()).delete(any())
    }

    @Test
    fun movedAcceptConflictsWhenTargetIsAnotherFeed() {
        val feed = feed()
        val sync = FeedSyncEntity(feedId = feedId, etag = "e", movedToUrl = "https://example.com/taken.xml")
        whenever(feeds.findById(feedId)).thenReturn(Optional.of(feed))
        whenever(syncRows.findById(feedId)).thenReturn(Optional.of(sync))
        whenever(feeds.findByXmlUrl("https://example.com/taken.xml"))
            .thenReturn(FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/taken.xml", title = "Other"))

        val error = assertFailsWith<ApiException> { service.acceptMoved(userId, feedId) }

        assertEquals(org.springframework.http.HttpStatus.CONFLICT, error.status)
    }

    @Test
    fun bulkRemovePreviewRejectsEmptySelection() {
        whenever(feeds.findAllById(any<List<UUID>>())).thenReturn(emptyList())

        assertFailsWith<ApiException> { service.previewBulkRemove(listOf(feedId)) }
        assertFailsWith<ApiException> { service.previewBulkRemove(emptyList()) }
    }

    @Test
    fun movedListSelectsByMovedRowsNotStalestWindow() {
        val sync = FeedSyncEntity(feedId = feedId, movedToUrl = "https://example.com/new.xml")
        whenever(syncRows.findByMovedToUrlIsNotNull(any())).thenReturn(listOf(sync))
        whenever(feeds.findAllById(listOf(feedId))).thenReturn(listOf(feed()))
        whenever(syncRows.findAllById(listOf(feedId))).thenReturn(listOf(sync))
        whenever(feeds.articleCounts(listOf(feedId))).thenReturn(emptyList())

        val moved = service.movedList(50)

        assertEquals(listOf(feedId), moved.map { it.feedId })
        assertTrue(moved.single().movedToUrlPresent)
    }

    @Test
    fun opsRowWithoutSyncRowUsesDefaultsAndSkipsUnknownIds() {
        val unknown = UUID.randomUUID()
        whenever(feeds.findAllById(listOf(feedId, unknown))).thenReturn(listOf(feed()))
        whenever(syncRows.findAllById(listOf(feedId, unknown))).thenReturn(emptyList())
        whenever(feeds.articleCounts(listOf(feedId, unknown))).thenReturn(emptyList())

        val rows = service.listOps(listOf(feedId, unknown))

        assertEquals(1, rows.size)
        val row = rows.single()
        assertEquals(null, row.lastFetchedAt)
        assertEquals(null, row.lastError)
        assertEquals(0, row.consecutiveFailures)
        assertEquals(null, row.nextAttemptAt)
        assertFalse(row.hasEtag)
        assertFalse(row.hasLastModified)
        assertFalse(row.movedToUrlPresent)
        assertEquals(0L, row.articleCount)
    }

    @Test
    fun opsRowWithFullSyncRowProjectsAllFields() {
        val sync = FeedSyncEntity(
            feedId = feedId,
            etag = "e",
            lastModified = "Mon, 01 Jan 2024 00:00:00 GMT",
            lastFetchedAt = Instant.parse("2026-12-01T00:00:00Z"),
            lastError = "GET https://secret.example/x failed badly",
            consecutiveFailures = 2,
            nextAttemptAt = Instant.parse("2026-12-12T00:00:00Z"),
            movedToUrl = "https://example.com/new.xml",
            paused = true,
        )
        whenever(feeds.findAllById(listOf(feedId))).thenReturn(listOf(feed()))
        whenever(syncRows.findAllById(listOf(feedId))).thenReturn(listOf(sync))
        whenever(feeds.articleCounts(listOf(feedId))).thenReturn(emptyList())

        val row = service.listOps(listOf(feedId)).single()

        assertTrue(row.hasLastModified)
        assertTrue(row.paused)
        assertTrue(row.movedToUrlPresent)
        val error = checkNotNull(row.lastError)
        assertTrue(error.contains("<url>"))
        assertFalse(error.contains("secret.example"))
    }

    @Test
    fun resumeExistingRowAuditsResume() {
        val existing = FeedSyncEntity(feedId = feedId, paused = true)
        whenever(feeds.findById(feedId)).thenReturn(Optional.of(feed()))
        whenever(syncRows.findById(feedId)).thenReturn(Optional.of(existing))

        service.setPaused(userId, feedId, false)

        assertFalse(existing.paused)
        verify(audit).record(eq(userId), eq("admin.feeds.resume"), eq("feed=$feedId"))
    }

    @Test
    fun acceptMovedFailsWhenSyncRowMissingOrUnmoved() {
        whenever(feeds.findById(feedId)).thenReturn(Optional.of(feed()))
        whenever(syncRows.findById(feedId)).thenReturn(Optional.empty())
        assertFailsWith<ApiException> { service.acceptMoved(userId, feedId) }
        whenever(syncRows.findById(feedId))
            .thenReturn(Optional.of(FeedSyncEntity(feedId = feedId, movedToUrl = null)))
        assertFailsWith<ApiException> { service.acceptMoved(userId, feedId) }
    }

    @Test
    fun acceptMovedAllowsTargetThatIsTheSameFeed() {
        val feed = feed()
        val sync = FeedSyncEntity(feedId = feedId, movedToUrl = feed.xmlUrl)
        whenever(feeds.findById(feedId)).thenReturn(Optional.of(feed))
        whenever(syncRows.findById(feedId)).thenReturn(Optional.of(sync))
        whenever(feeds.findByXmlUrl(feed.xmlUrl)).thenReturn(feed)

        service.acceptMoved(userId, feedId)

        assertEquals(null, sync.movedToUrl)
    }

    @Test
    fun skipMovedFailsWithoutMovedUrl() {
        whenever(feeds.findById(feedId)).thenReturn(Optional.of(feed()))
        whenever(syncRows.findById(feedId)).thenReturn(Optional.empty())
        assertFailsWith<ApiException> { service.skipMoved(userId, feedId) }
        whenever(syncRows.findById(feedId))
            .thenReturn(Optional.of(FeedSyncEntity(feedId = feedId, movedToUrl = null)))
        assertFailsWith<ApiException> { service.skipMoved(userId, feedId) }
    }

    private fun stubBulkRemove(first: FeedEntity, other: UUID, second: FeedEntity, row: SavedSearchEntity) {
        whenever(feeds.findAllById(any<List<UUID>>())).thenReturn(listOf(first, second))
        whenever(subs.countByFeedId(feedId)).thenReturn(1L)
        whenever(subs.countByFeedId(other)).thenReturn(1L)
        whenever(feeds.articleCounts(any())).thenReturn(emptyList())
        whenever(subs.findByFeedId(feedId)).thenReturn(listOf(SubscriptionEntity(userId = userId, feedId = feedId)))
        whenever(subs.findByFeedId(other)).thenReturn(emptyList())
        whenever(feeds.findById(feedId)).thenReturn(Optional.of(first))
        whenever(feeds.findById(other)).thenReturn(Optional.of(second))
        whenever(savedSearches.findByScopeKindAndScopeId("feed", feedId)).thenReturn(listOf(row))
        whenever(savedSearches.findByScopeKindAndScopeId("feed", other)).thenReturn(emptyList())
    }

    @Test
    fun bulkRemoveApplyDeletesMembershipsSubsAndFeed() {
        val other = UUID.randomUUID()
        val first = feed()
        val second = FeedEntity(id = other, xmlUrl = "https://b.example/x", title = "B")
        val row =
            SavedSearchEntity(id = UUID.randomUUID(), userId = UUID.randomUUID(), scopeKind = "feed", scopeId = feedId)
        stubBulkRemove(first, other, second, row)
        val preview = service.previewBulkRemove(listOf(feedId, other))

        service.applyBulkRemove(userId, listOf(feedId, other), preview.confirmToken)

        verify(subs).deleteByFeedId(feedId)
        verify(feeds).delete(first)
        verify(feeds).delete(second)
        verify(savedSearches).saveAll(listOf(row))
        assertEquals("all", row.scopeKind)
        assertEquals(null, row.scopeId)
        verify(audit).record(eq(userId), eq("admin.feeds.bulkRemove"), eq("feeds=2"))
    }

    @Test
    fun opsRowWithSyncButNoValidatorsAndOddUrls() {
        val sync = FeedSyncEntity(feedId = feedId, etag = null, lastModified = "Mon, 01 Jan 2024 00:00:00 GMT")
        val odd = FeedEntity(id = feedId, xmlUrl = "ht tp://bad url", title = "Odd")
        whenever(feeds.findAllById(listOf(feedId))).thenReturn(listOf(odd))
        whenever(syncRows.findAllById(listOf(feedId))).thenReturn(listOf(sync))
        whenever(feeds.articleCounts(listOf(feedId))).thenReturn(emptyList())

        val row = service.listOps(listOf(feedId)).single()

        assertFalse(row.hasEtag)
        assertTrue(row.hasLastModified)
        assertEquals("", row.host)
    }

    @Test
    fun applyBulkRemoveRejectsEmptySelection() {
        whenever(feeds.findAllById(any<List<UUID>>())).thenReturn(emptyList())

        assertFailsWith<ApiException> { service.applyBulkRemove(userId, listOf(feedId), "tok") }
    }
}
