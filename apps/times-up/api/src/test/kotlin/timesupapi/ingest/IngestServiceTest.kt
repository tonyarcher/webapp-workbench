package timesupapi.ingest
import org.mockito.kotlin.any
import org.mockito.kotlin.anyOrNull
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.clearInvocations
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.activitypub.ActivityPubIngestService
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleMaintenanceRepo
import timesupapi.articles.ArticleRepo
import timesupapi.articles.makeArticleId
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.ParsedItem
import timesupapi.fetch.FeedFetcher
import timesupapi.fetch.PageFetcher
import timesupapi.platform.MAX_ARTICLES_PER_FEED
import timesupapi.reddit.RedditIngestService
import timesupapi.scrape.SemanticListExtractor
import timesupapi.storage.BodyStore
import timesupapi.storage.GzipTextCodec
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private const val PAGE_URL = "https://example.com/blog"
private const val PAGE_HTML = """
    <article><h2><a href="/one">One</a></h2><p>first</p></article>
    <article><h2><a href="/two">Two</a></h2><p>second</p></article>
"""

private const val FULL_BODY = "This is the article body with enough text to be considered a real paragraph by the " +
    "extractor. It keeps going so the text density score is comfortably above the minimum for the main-article " +
    "heuristic. A final sentence closes the piece and makes the whole fragment unmistakably article-like."

private fun rssItem(guid: String, title: String = "x") = """
    <item><title>$title</title><link>https://example.com/x</link>
      <guid>""" + guid + """</guid>
      <pubDate>Thu, 19 Nov 2026 00:00:00 GMT</pubDate><description>hi</description>
    </item>
""".trimIndent()

private fun rssWith(item: String) = """<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>""" +
    item + """</channel></rss>"""

class IngestServiceTest {
    private val feeds: FeedRepo = mock()
    private val articles: ArticleRepo = mock()
    private val maintenance: ArticleMaintenanceRepo = mock()
    private val sync: IngestSync = mock()
    private val pending: PendingApply = mock()
    private val fetcher: FeedFetcher = mock()
    private val pages: PageFetcher = mock()
    private val bodyStore: BodyStore = mock()
    private val activity: ActivityPubIngestService = mock()
    private val reddit: RedditIngestService = mock()
    private val mirror: timesupapi.silo.SiloMirror = mock()
    private val ingest = IngestService(
        feeds,
        articles,
        maintenance,
        sync,
        pending,
        fetcher,
        pages,
        bodyStore,
        testTransactionTemplate(),
        mock(),
        activity,
        mock(),
        reddit,
        mirror,
    )

    private val rss = """
        <?xml version="1.0"?><rss version="2.0"><channel><title>t</title>
        <item><title>x</title><link>https://example.com/x</link></item>
        </channel></rss>
    """.trimIndent()

    @Test
    fun redditFeedDelegatesToRedditIngest() {
        val feed =
            FeedEntity(
                id = UUID.randomUUID(),
                xmlUrl = "https://www.reddit.com/r/programming/hot.json?raw_json=1",
                sourceKind = "reddit",
            )
        whenever(feeds.findById(feed.id!!)).thenReturn(java.util.Optional.of(feed))
        ingest.fetchAndIngest(feed.id!!)
        verify(reddit).ingest(feed)
        verify(fetcher, never()).fetch(any(), any(), any())
    }

    @Test
    fun activityPubFeedDelegatesToActivityIngest() {
        val feed =
            FeedEntity(
                id = UUID.randomUUID(),
                xmlUrl = "https://example.social/users/alice",
                sourceKind = "activitypub",
            )
        whenever(feeds.findById(feed.id!!)).thenReturn(java.util.Optional.of(feed))
        ingest.fetchAndIngest(feed.id!!)
        verify(activity).ingest(feed)
        verify(fetcher, never()).fetch(any(), any(), any())
    }

    @Test
    fun newArticleStoresFeedBodyWithoutPageFetch() {
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", title = "t")
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }

        ingest.ingestXml(feed, rssWith(rssItem("g1")))

        val body = argumentCaptor<String>()
        verify(bodyStore).put(any(), body.capture())
        assertEquals("hi", body.firstValue)
        verify(pages, never()).fetchHtml(any())
    }

    @Test
    fun ingestCapsItemsBeforePerItemWork() {
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", title = "t")
        val items = (1..MAX_ARTICLES_PER_FEED + 1).joinToString("") { rssItem("g$it") }

        ingest.ingestXml(feed, rssWith(items))

        verify(articles, times(MAX_ARTICLES_PER_FEED)).save(any())
        verify(pages, never()).fetchHtml(any())
    }

    @Test
    fun pollKeepsExtractedBody() {
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", title = "t")
        val guid = "g1"
        whenever(pages.fetchHtml("https://example.com/x")).thenReturn("<article><p>$FULL_BODY</p></article>")
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        ingest.ingestXml(feed, rssWith(rssItem(guid)))
        val stored = argumentCaptor<ArticleEntity>()
        verify(articles).save(stored.capture())
        org.mockito.kotlin.clearInvocations(articles, maintenance, bodyStore)
        whenever(articles.findByFeedIdAndGuid(feed.id!!, guid)).thenReturn(stored.firstValue)
        whenever(bodyStore.get(stored.firstValue.id)).thenReturn("hi")

        ingest.ingestXml(feed, rssWith(rssItem(guid)))

        verify(articles, org.mockito.kotlin.never()).save(any())
    }

    @Test
    fun offloadedRowIsNotRewrittenOnEveryPoll() {
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", title = "t")
        val guid = "g1"
        whenever(pages.fetchHtml("https://example.com/x")).thenReturn("<article><p>$FULL_BODY</p></article>")
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        ingest.ingestXml(feed, rssWith(rssItem(guid)))
        val stored = argumentCaptor<ArticleEntity>()
        verify(articles).save(stored.capture())
        clearInvocations(articles, maintenance, bodyStore)
        val offloaded = stored.firstValue
        val fullExcerpt = offloaded.excerpt ?: ""
        offloaded.excerpt = ""
        offloaded.excerptKey = "rss/excerpts/${GzipTextCodec.digestHex(fullExcerpt)}.txt.gz"
        whenever(articles.findByFeedIdAndGuid(feed.id!!, guid)).thenReturn(offloaded)
        whenever(bodyStore.get(offloaded.id)).thenReturn("hi")

        ingest.ingestXml(feed, rssWith(rssItem(guid)))

        verify(articles, org.mockito.kotlin.never()).save(any())
    }

    @Test
    fun offloadedRowWithChangedExcerptIsRewritten() {
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", title = "t")
        val guid = "g1"
        whenever(pages.fetchHtml("https://example.com/x")).thenReturn("<article><p>$FULL_BODY</p></article>")
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        ingest.ingestXml(feed, rssWith(rssItem(guid)))
        val stored = argumentCaptor<ArticleEntity>()
        verify(articles).save(stored.capture())
        clearInvocations(articles, maintenance, bodyStore)
        val offloaded = stored.firstValue
        offloaded.excerpt = ""
        offloaded.excerptKey = "rss/excerpts/${GzipTextCodec.digestHex("older text")}.txt.gz"
        whenever(articles.findByFeedIdAndGuid(feed.id!!, guid)).thenReturn(offloaded)
        whenever(bodyStore.get(offloaded.id)).thenReturn("hi")

        ingest.ingestXml(feed, rssWith(rssItem(guid)))

        val saved = argumentCaptor<ArticleEntity>()
        verify(articles).save(saved.capture())
        assertTrue(saved.firstValue.excerptKey == null)
    }

    @Test
    fun changedItemKeepsExtractedBody() {
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", title = "t")
        val guid = "g1"
        whenever(pages.fetchHtml("https://example.com/x")).thenReturn("<article><p>$FULL_BODY</p></article>")
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        ingest.ingestXml(feed, rssWith(rssItem(guid)))
        val stored = argumentCaptor<ArticleEntity>()
        verify(articles).save(stored.capture())
        org.mockito.kotlin.clearInvocations(articles, maintenance, bodyStore)
        whenever(articles.findByFeedIdAndGuid(feed.id!!, guid)).thenReturn(stored.firstValue)
        whenever(bodyStore.get(stored.firstValue.id)).thenReturn("<p>$FULL_BODY</p>")

        ingest.ingestXml(feed, rssWith(rssItem(guid, title = "rewritten")))

        val saved = argumentCaptor<ArticleEntity>()
        verify(articles).save(saved.capture())
        assertEquals("rewritten", saved.firstValue.title)
        val body = argumentCaptor<String>()
        verify(bodyStore).put(any(), body.capture())
        assertEquals("<p>$FULL_BODY</p>", body.firstValue)
    }

    @Test
    fun changedItemFillsBlankBodyFromFeed() {
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", title = "t")
        val guid = "g1"
        val existing = ArticleEntity(
            id = makeArticleId(feed.id!!.toString(), guid),
            feedId = feed.id!!,
            guid = guid,
            title = "old",
        )
        whenever(articles.findByFeedIdAndGuid(feed.id!!, guid)).thenReturn(existing)
        whenever(bodyStore.get(existing.id)).thenReturn("   ")
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }

        ingest.ingestXml(feed, rssWith(rssItem(guid)))

        val body = argumentCaptor<String>()
        verify(bodyStore).put(any(), body.capture())
        assertEquals("hi", body.firstValue)
    }

    @Test
    fun unchangedArticleIsNotRewritten() {
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", title = "t")
        val guid = "g1"
        val item = rssItem(guid)
        val xml = rssWith(item)
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        ingest.ingestXml(feed, xml)
        val stored = argumentCaptor<ArticleEntity>()
        verify(articles).save(stored.capture())
        org.mockito.kotlin.clearInvocations(articles, maintenance)
        whenever(articles.findByFeedIdAndGuid(feed.id!!, guid)).thenReturn(stored.firstValue)

        ingest.ingestXml(feed, xml)

        verify(articles, org.mockito.kotlin.never()).save(any())
        verify(maintenance, org.mockito.kotlin.never()).updatePopularity(any(), any())
    }

    @Test
    fun changedArticleIsSavedAgain() {
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", title = "t")
        val guid = "g1"
        val existing = ArticleEntity(
            id = makeArticleId(feed.id!!.toString(), guid),
            feedId = feed.id!!,
            guid = guid,
            title = "old",
        )
        whenever(articles.findByFeedIdAndGuid(feed.id!!, guid)).thenReturn(existing)
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }

        ingest.ingestXml(feed, rssWith(rssItem(guid)))

        verify(articles).save(any())
    }

    @Test
    fun newArticleWritesBodyToStore() {
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", title = "t")
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }

        ingest.ingestXml(feed, rssWith(rssItem("g1")))

        verify(bodyStore).put(makeArticleId(feed.id!!.toString(), "g1"), "hi")
    }

    @Test
    fun unchangedArticleDoesNotRewriteBody() {
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", title = "t")
        val guid = "g1"
        val xml = rssWith(rssItem(guid))
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        ingest.ingestXml(feed, xml)
        val stored = argumentCaptor<ArticleEntity>()
        verify(articles).save(stored.capture())
        clearInvocations(articles, maintenance, bodyStore)
        whenever(articles.findByFeedIdAndGuid(feed.id!!, guid)).thenReturn(stored.firstValue)

        ingest.ingestXml(feed, xml)

        verify(bodyStore, org.mockito.kotlin.never()).put(any(), any())
    }

    @Test
    fun ingestMirrorsSavedArticlesToSilo() {
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", title = "t")
        val xml = "<rss version=\"2.0\"><channel><title>t</title>" +
            "<item><title>Story</title><link>https://example.com/one</link><guid>g1</guid></item></channel></rss>"
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        whenever(articles.findByFeedIdAndGuid(any(), any())).thenReturn(null)
        ingest.ingestXml(feed, xml)
        val captor = argumentCaptor<List<ArticleEntity>>()
        verify(mirror).mirror(eq(feed), captor.capture())
        assertEquals(1, captor.firstValue.size)
        assertEquals("Story", captor.firstValue.first().title)
    }

    @Test
    fun mirrorFailureNeverFailsIngest() {
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", title = "t")
        val xml = "<rss version=\"2.0\"><channel><title>t</title>" +
            "<item><title>Story</title><link>https://example.com/one</link><guid>g1</guid></item></channel></rss>"
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        whenever(articles.findByFeedIdAndGuid(any(), any())).thenReturn(null)
        whenever(mirror.mirror(any(), any())).thenThrow(IllegalStateException("silo down"))
        ingest.ingestXml(feed, xml)
        verify(articles).save(any<ArticleEntity>())
    }

    @Test
    fun ingestsJsonFeedText() {
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/feed.json", title = "t")
        val json = """
            {"version":"https://jsonfeed.org/version/1.1","title":"JSON","items":[
              {"id":"j1","url":"https://example.com/j1","title":"Story","content_text":"body"}
            ]}
        """.trimIndent()
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }

        ingest.ingestXml(feed, json)

        val captor = argumentCaptor<ArticleEntity>()
        verify(articles).save(captor.capture())
        assertEquals("Story", captor.firstValue.title)
        verify(sync).maybeRename(feed, "JSON")
    }

    @Test
    fun jsoupAndExtractorWork() {
        val doc = org.jsoup.Jsoup.parse(PAGE_HTML, PAGE_URL)
        assertEquals(2, SemanticListExtractor().extract(doc, PAGE_URL).size)
    }

    @Test
    fun ingestsWatchedPageItems() {
        val feed = watchedFeed()
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        ingest.ingestScrapedHtml(feed, PAGE_HTML)

        val captor = argumentCaptor<ArticleEntity>()
        verify(articles, times(2)).save(captor.capture())
        assertEquals("One", captor.allValues[0].title)
        assertEquals("https://example.com/one", captor.allValues[0].link)
        verify(sync).saveOk(feed.id!!, null, null)
        assertTrue(feed.lastScrapeAt != null)
    }

    @Test
    fun retryAfterResultRecordsFlooredError() {
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://example.com/rss", title = "t")
        whenever(feeds.findById(feed.id!!)).thenReturn(java.util.Optional.of(feed))
        whenever(sync.meta(feed.id!!)).thenReturn(null to null)
        whenever(fetcher.fetch(any(), anyOrNull(), anyOrNull()))
            .thenReturn(timesupapi.fetch.FetchResult(429, retryAfterSeconds = 120L))
        ingest.fetchAndIngest(feed.id!!)
        verify(sync).saveError(feed.id!!, "HTTP 429", 120L)
    }

    @Test
    fun scrapeFetchFailureIsRecorded() {
        val feed = watchedFeed()
        val service = serviceWithPages(object : PageFetcher {
            override fun fetchHtml(url: String): String = throw IllegalStateException("down")
        })

        service.scrapeAndIngest(feed)

        verify(sync).saveError(feed.id!!, "down")
    }

    @Test
    fun scrapeWithNoListIsRecorded() {
        val feed = watchedFeed()
        val service = serviceWithPages(object : PageFetcher {
            override fun fetchHtml(url: String): String = "<p>nothing</p>"
        })

        service.scrapeAndIngest(feed)

        verify(sync).saveError(feed.id!!, "No article list found on this page")
    }

    @Test
    fun scrapeWithNoMatchesIsRecorded() {
        val feed = watchedFeed()
        feed.itemSelector = ".missing"

        ingest.ingestScrapedHtml(feed, PAGE_HTML)

        verify(sync).saveError(feed.id!!, "No articles found on page")
    }

    private fun serviceWithPages(pages: PageFetcher) = IngestService(
        feeds,
        articles,
        maintenance,
        sync,
        pending,
        fetcher,
        pages,
        bodyStore,
        testTransactionTemplate(),
        mock(),
        mock(),
        mock(),
        mock(),
        mock(),
    )

    private fun watchedFeed() = FeedEntity(
        id = UUID.randomUUID(),
        xmlUrl = PAGE_URL,
        title = "Blog",
        sourceKind = "scrape",
        pageUrl = PAGE_URL,
    )

    @Test
    fun clientItemsRunTheScrapeSavePipeline() {
        val feed = watchedFeed().apply { sourceKind = "browser" }
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }
        val now = System.currentTimeMillis()
        val items = listOf(
            ParsedItem(guid = "g1", title = "One", published = now, link = "https://example.com/one"),
            ParsedItem(guid = "g2", title = "Two", published = now, link = "https://example.com/two"),
        )

        val saved = ingest.ingestClientItems(feed, items)

        assertEquals(2, saved)
        val captor = argumentCaptor<ArticleEntity>()
        verify(articles, times(2)).save(captor.capture())
        assertEquals("scrape", captor.allValues[0].sourceKind)
        assertEquals("scrape", captor.allValues[0].fetchMode)
        verify(sync).saveOk(feed.id!!, null, null)
        assertTrue(feed.lastScrapeAt != null)
    }

    @Test
    fun clientItemsWithNoItemsIsRecorded() {
        val feed = watchedFeed().apply { sourceKind = "browser" }

        val saved = ingest.ingestClientItems(feed, emptyList())

        assertEquals(0, saved)
        verify(sync).saveError(feed.id!!, "No articles from browser render")
        verify(articles, never()).save(any<ArticleEntity>())
    }

    @Test
    fun browserFeedFallsBackToServerScrapeFetch() {
        val feed = watchedFeed().apply { sourceKind = "browser" }
        whenever(feeds.findById(feed.id!!)).thenReturn(java.util.Optional.of(feed))
        whenever(pages.fetchHtml(PAGE_URL)).thenReturn(PAGE_HTML)
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }

        ingest.fetchAndIngest(feed.id!!)

        verify(pages).fetchHtml(PAGE_URL)
        verify(fetcher, never()).fetch(any(), any(), any())
        verify(sync).saveOk(feed.id!!, null, null)
    }

    @Test
    fun popularityRefreshStaysOnIngestedFeed() {
        val feedId = UUID.randomUUID()
        val feed = FeedEntity(id = feedId, xmlUrl = "https://example.com/rss", title = "t")
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { it.getArgument(0) }

        ingest.ingestXml(feed, rss)

        val feedCaptor = argumentCaptor<UUID>()
        val linksCaptor = argumentCaptor<Array<String>>()
        verify(maintenance).updatePopularity(feedCaptor.capture(), linksCaptor.capture())
        assertEquals(feedId, feedCaptor.firstValue)
        assertTrue(linksCaptor.firstValue.isNotEmpty())
        verify(maintenance).updateLonelyHot(feedId)
    }
}
