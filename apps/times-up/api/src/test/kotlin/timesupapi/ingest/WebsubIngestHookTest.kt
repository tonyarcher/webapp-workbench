package timesupapi.ingest

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleMaintenanceRepo
import timesupapi.articles.ArticleRepo
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.fetch.FeedFetcher
import timesupapi.fetch.PageFetcher
import timesupapi.storage.BodyStore
import timesupapi.websub.WebsubDiscoveryService
import java.util.UUID
import kotlin.test.Test

private const val HUB_ITEM = """<item><title>x</title><link>https://example.com/x</link>""" +
    """<guid>g1</guid><pubDate>Thu, 19 Nov 2026 00:00:00 GMT</pubDate>""" +
    """<description>hi</description></item>"""

class WebsubIngestHookTest {
    private val feeds: FeedRepo = mock()
    private val articles: ArticleRepo = mock()
    private val maintenance: ArticleMaintenanceRepo = mock()
    private val sync: IngestSync = mock()
    private val pending: PendingApply = mock()
    private val fetcher: FeedFetcher = mock()
    private val pages: PageFetcher = mock()
    private val bodyStore: BodyStore = mock()
    private val discovery: WebsubDiscoveryService = mock()
    private val ingest = IngestService(
        feeds, articles, maintenance, sync, pending, fetcher, pages, bodyStore,
        testTransactionTemplate(), discovery, mock(), mock(), mock(), mock(),
    )
    private val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", title = "t")

    @Test
    fun hubFeedRecordsDiscovery() {
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        val xml = """<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">""" +
            """<channel><title>t</title><link>https://example.com/</link>""" +
            """<atom:link rel="hub" href="https://hub.example.com/push"/>""" +
            """<atom:link rel="self" href="https://example.com/rss"/>""" +
            HUB_ITEM + """</channel></rss>"""
        ingest.ingestXml(feed, xml)
        verify(discovery).recordDiscovery(any(), any())
    }

    @Test
    fun hubLessFeedSkipsDiscovery() {
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        val xml = """<rss version="2.0"><channel><title>t</title>""" + HUB_ITEM + """</channel></rss>"""
        ingest.ingestXml(feed, xml)
        verify(discovery, never()).recordDiscovery(any(), any())
    }
}
