package timesupapi.websub

import org.mockito.Mockito.mock
import org.mockito.kotlin.any
import org.mockito.kotlin.never
import org.mockito.kotlin.timeout
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.feeds.FeedSyncEntity
import timesupapi.feeds.FeedSyncRepo
import timesupapi.ingest.FeedBackoff
import timesupapi.ingest.IngestService
import timesupapi.ingest.IngestSync
import timesupapi.poller.FeedPoller
import java.time.Instant
import java.util.UUID
import kotlin.test.Test

private const val HOUR_SECONDS = 60L * 60L

class WebsubPollerTest {
    private val ingest = mock(IngestService::class.java)
    private val syncRows = mock(FeedSyncRepo::class.java)
    private val sync = mock(IngestSync::class.java)
    private val websubRows = mock(WebsubRepo::class.java)

    private fun poller(): FeedPoller = FeedPoller(
        ingest,
        syncRows,
        sync,
        FeedBackoff(syncRows),
        WebsubService(websubRows),
    )

    @Test
    fun activeLeaseSkipsScheduledPoll() {
        val active = UUID.randomUUID()
        val plain = UUID.randomUUID()
        whenever(websubRows.findAll()).thenReturn(listOf(activeRow(active)))
        whenever(syncRows.findDue(any(), any(), any())).thenReturn(
            listOf(FeedSyncEntity(feedId = active), FeedSyncEntity(feedId = plain)),
        )
        val p = poller()
        p.scheduledTick()
        p.destroy()
        verify(ingest, never()).fetchAndIngest(active)
        verify(ingest).fetchAndIngest(plain)
    }

    @Test
    fun forcedQueueIgnoresLease() {
        val active = UUID.randomUUID()
        whenever(websubRows.findAll()).thenReturn(listOf(activeRow(active)))
        val p = poller()
        p.queue(listOf(active))
        verify(ingest, timeout(5_000L)).fetchAndIngest(active)
        p.destroy()
    }

    private fun activeRow(feedId: UUID): WebsubEntity = WebsubEntity(
        feedId = feedId,
        hubUrl = "https://hub.example.com/push",
        topicUrl = "https://example.com/rss.xml",
        secret = "sekret",
        leaseExpiresAt = Instant.now().plusSeconds(HOUR_SECONDS),
        status = "active",
    )
}
