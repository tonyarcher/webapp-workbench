package timesupapi.atprotocol

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.articles.ArticleMaintenanceRepo
import timesupapi.articles.ArticleRepo
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.ingest.IngestSync
import timesupapi.ingest.PendingApply
import timesupapi.ingest.testTransactionTemplate
import timesupapi.platform.ApiException
import timesupapi.storage.BodyStore
import java.util.UUID
import kotlin.test.Test

private const val DID = "did:plc:alice123"
private val FEED_JSON = """{"feed":[{"post":{"uri":"at://did:plc:alice123/app.bsky.feed.post/1",""" +
    """"author":{"did":"did:plc:alice123","handle":"alice.bsky.social"},"record":{"${'$'}type":"app.bsky.feed.post","text":"hello","createdAt":"2026-11-01T10:00:00.000Z"},"indexedAt":"2026-11-01T10:00:00.000Z"}}]}"""

class AtprotocolIngestServiceTest {
    private val resolver: AtprotocolResolver = mock()
    private val fetcher: AtprotocolFetcher = mock()
    private val feeds: FeedRepo = mock()
    private val articles: ArticleRepo = mock()
    private val maintenance: ArticleMaintenanceRepo = mock()
    private val pending: PendingApply = mock()
    private val bodyStore: BodyStore = mock()
    private val sync: IngestSync = mock()
    private val service = AtprotocolIngestService(
        fetcher,
        feeds,
        articles,
        maintenance,
        pending,
        bodyStore,
        sync,
        testTransactionTemplate(),
        mock(),
    )
    private val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "at://$DID", sourceKind = "atprotocol")

    @Test
    fun happyPathSavesItemsAndOk() {
        whenever(fetcher.getJson(any())).thenReturn(FEED_JSON)
        whenever(articles.findByFeedIdAndGuid(any(), any())).thenReturn(null)
        whenever(articles.save(any<timesupapi.articles.ArticleEntity>())).thenAnswer { it.getArgument(0) }
        service.ingest(feed)
        verify(articles).save(any<timesupapi.articles.ArticleEntity>())
        verify(sync).saveOk(feed.id!!, null, null)
        verify(sync, never()).saveError(any(), any())
    }

    @Test
    fun emptyFeedStillSavesOk() {
        whenever(fetcher.getJson(any())).thenReturn("{\"feed\":[]}")
        service.ingest(feed)
        verify(articles, never()).save(any<timesupapi.articles.ArticleEntity>())
        verify(sync).saveOk(feed.id!!, null, null)
    }

    @Test
    fun fetchFailureRecordsError() {
        whenever(fetcher.getJson(any())).thenThrow(IllegalStateException("HTTP 500"))
        service.ingest(feed)
        verify(sync).saveError(feed.id!!, "HTTP 500")
    }

    @Test
    fun badUrlRecordsError() {
        whenever(fetcher.getJson(any())).thenThrow(IllegalArgumentException("bad redirect"))
        service.ingest(feed)
        verify(sync).saveError(feed.id!!, "bad redirect")
    }

    @Test
    fun apiExceptionFromFetchRecordsError() {
        whenever(fetcher.getJson(any())).thenThrow(
            ApiException(org.springframework.http.HttpStatus.NOT_FOUND, "No such account"),
        )
        service.ingest(feed)
        verify(sync).saveError(feed.id!!, "No such account")
    }

    @Test
    fun nullMessageFetchFailureRecordsFallback() {
        whenever(fetcher.getJson(any())).thenThrow(IllegalStateException(null as String?))
        service.ingest(feed)
        verify(sync).saveError(feed.id!!, "fetch failed")
    }
}
