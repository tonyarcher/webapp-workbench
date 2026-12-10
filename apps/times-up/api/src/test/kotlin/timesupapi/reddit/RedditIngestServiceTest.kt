package timesupapi.reddit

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
import timesupapi.storage.BodyStore
import java.util.UUID
import kotlin.test.Test

private const val LISTING_JSON =
    """{"kind":"Listing","data":{"children":[{"kind":"t3","data":{"id":"abc","name":"t3_abc",""" +
        """"title":"Hello","selftext":"body","score":5,"num_comments":2,"author":"alice","permalink":"/r/programming/comments/abc/hello/","created_utc":1793527200.0,"thumbnail":"self"}}]}}"""

class RedditIngestServiceTest {
    private val client: RedditClient = mock()
    private val feeds: FeedRepo = mock()
    private val articles: ArticleRepo = mock()
    private val maintenance: ArticleMaintenanceRepo = mock()
    private val pending: PendingApply = mock()
    private val bodyStore: BodyStore = mock()
    private val sync: IngestSync = mock()
    private val service = RedditIngestService(
        client,
        feeds,
        articles,
        maintenance,
        pending,
        bodyStore,
        sync,
        testTransactionTemplate(),
        mock(),
    )
    private val feed = FeedEntity(
        id = UUID.randomUUID(),
        xmlUrl = "https://www.reddit.com/r/programming/hot.json?raw_json=1",
        sourceKind = "reddit",
    )

    @Test
    fun happyPathSavesAndOk() {
        whenever(client.getJson(any())).thenReturn(LISTING_JSON)
        whenever(articles.findByFeedIdAndGuid(any(), any())).thenReturn(null)
        whenever(articles.save(any<timesupapi.articles.ArticleEntity>())).thenAnswer { it.getArgument(0) }
        service.ingest(feed)
        verify(articles).save(any<timesupapi.articles.ArticleEntity>())
        verify(sync).saveOk(feed.id!!, null, null)
        verify(sync, never()).saveError(any(), any())
    }

    @Test
    fun emptyListingStillSavesOk() {
        whenever(client.getJson(any())).thenReturn("""{"data":{"children":[]}}""")
        service.ingest(feed)
        verify(articles, never()).save(any<timesupapi.articles.ArticleEntity>())
        verify(sync).saveOk(feed.id!!, null, null)
    }

    @Test
    fun notConfiguredRecordsError() {
        whenever(client.getJson(any())).thenThrow(IllegalStateException(REDDIT_NOT_CONFIGURED))
        service.ingest(feed)
        verify(sync).saveError(feed.id!!, REDDIT_NOT_CONFIGURED)
    }

    @Test
    fun http403RecordsError() {
        whenever(client.getJson(any())).thenThrow(IllegalStateException("HTTP 403"))
        service.ingest(feed)
        verify(sync).saveError(feed.id!!, "HTTP 403")
    }

    @Test
    fun badUrlRecordsError() {
        whenever(client.getJson(any())).thenThrow(IllegalArgumentException("bad url"))
        service.ingest(feed)
        verify(sync).saveError(feed.id!!, "bad url")
    }
}
