package timesupapi.activitypub

import org.mockito.kotlin.any
import org.mockito.kotlin.anyOrNull
import org.mockito.kotlin.eq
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
import kotlin.test.assertEquals

private const val ACTOR_URL = "https://example.social/users/alice"
private const val OUTBOX_URL = "https://example.social/users/alice/outbox"
private val OUTBOX_JSON = """
    {"type":"OrderedCollection","orderedItems":[{"type":"Create","actor":"https://example.social/users/alice",
    "object":{"type":"Note","id":"https://example.social/users/alice/statuses/9",
    "url":"https://example.social/@alice/9","published":"2026-12-01T10:00:00Z","content":"<p>hello fediverse</p>"}}]}
""".trimIndent()

class ActivityPubIngestServiceTest {
    private val resolver: ActivityPubResolver = mock()
    private val fetcher: ActivityPubFetcher = mock()
    private val feeds: FeedRepo = mock()
    private val articles: ArticleRepo = mock()
    private val maintenance: ArticleMaintenanceRepo = mock()
    private val pending: PendingApply = mock()
    private val bodyStore: BodyStore = mock()
    private val sync: IngestSync = mock()
    private val service = ActivityPubIngestService(
        resolver, fetcher, feeds, articles, maintenance, pending, bodyStore, sync, testTransactionTemplate(), mock(),
    )
    private val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = ACTOR_URL, sourceKind = "activitypub")
    private val actor = ActorDoc(
        actorId = ACTOR_URL,
        handle = "@alice@example.social",
        displayName = "Alice A (@alice@example.social)",
        profileUrl = "https://example.social/@alice",
        outboxUrl = OUTBOX_URL,
        iconUrl = null,
    )

    private fun stubOutbox(status: Int, body: String?, etag: String? = "e1", lastMod: String? = "m1") {
        whenever(resolver.fetchActor(ACTOR_URL)).thenReturn(actor)
        whenever(sync.meta(feed.id!!)).thenReturn(Pair(null, null))
        whenever(
            fetcher.getJson(any(), anyOrNull(), anyOrNull()),
        ).thenReturn(FetchedJson(status, body, etag, lastMod, OUTBOX_URL))
    }

    @Test
    fun happyPathSavesItemsAndOk() {
        stubOutbox(200, OUTBOX_JSON)
        whenever(articles.findByFeedIdAndGuid(any(), any())).thenReturn(null)
        whenever(articles.save(any<timesupapi.articles.ArticleEntity>())).thenAnswer { it.getArgument(0) }
        service.ingest(feed)
        verify(articles).save(any<timesupapi.articles.ArticleEntity>())
        verify(sync).maybeRename(feed, "Alice A (@alice@example.social)")
        verify(sync).saveOk(feed.id!!, "e1", "m1")
        verify(sync, never()).saveError(any(), any())
    }

    @Test
    fun notModifiedSkipsSave() {
        stubOutbox(304, null)
        service.ingest(feed)
        verify(articles, never()).save(any<timesupapi.articles.ArticleEntity>())
        verify(sync).saveOk(feed.id!!, "e1", "m1")
    }

    @Test
    fun emptyBodyRecordsError() {
        stubOutbox(200, null)
        service.ingest(feed)
        verify(sync).saveError(feed.id!!, "empty outbox response")
        verify(articles, never()).save(any<timesupapi.articles.ArticleEntity>())
    }

    @Test
    fun blankBodyRecordsError() {
        stubOutbox(200, " ")
        service.ingest(feed)
        verify(sync).saveError(feed.id!!, "empty outbox response")
    }

    @Test
    fun resolverFailureRecordsError() {
        whenever(
            resolver.fetchActor(ACTOR_URL),
        ).thenThrow(ApiException(org.springframework.http.HttpStatus.NOT_FOUND, "No such account"))
        service.ingest(feed)
        verify(sync).saveError(feed.id!!, "No such account")
    }

    @Test
    fun fetchFailureRecordsError() {
        whenever(resolver.fetchActor(ACTOR_URL)).thenReturn(actor)
        whenever(sync.meta(feed.id!!)).thenReturn(Pair(null, null))
        whenever(fetcher.getJson(any(), anyOrNull(), anyOrNull())).thenThrow(IllegalStateException("HTTP 500"))
        service.ingest(feed)
        verify(sync).saveError(feed.id!!, "HTTP 500")
    }

    @Test
    fun illegalArgumentFromOutboxRecordsError() {
        whenever(resolver.fetchActor(ACTOR_URL)).thenReturn(actor)
        whenever(sync.meta(feed.id!!)).thenReturn(Pair(null, null))
        whenever(fetcher.getJson(any(), anyOrNull(), anyOrNull())).thenThrow(IllegalArgumentException("bad redirect"))
        service.ingest(feed)
        verify(sync).saveError(feed.id!!, "bad redirect")
    }

    @Test
    fun linkedFirstPageIsFollowedOnce() {
        whenever(resolver.fetchActor(ACTOR_URL)).thenReturn(actor)
        whenever(sync.meta(feed.id!!)).thenReturn(Pair(null, null))
        whenever(fetcher.getJson(eq(OUTBOX_URL), anyOrNull(), anyOrNull())).thenReturn(
            FetchedJson(
                200,
                """{"type":"OrderedCollection","first":"https://example.social/users/alice/outbox?page=true"}""",
                null,
                null,
                OUTBOX_URL,
            ),
        )
        whenever(
            fetcher.getJson(eq("https://example.social/users/alice/outbox?page=true"), anyOrNull(), anyOrNull()),
        ).thenReturn(
            FetchedJson(200, OUTBOX_JSON, null, null, OUTBOX_URL),
        )
        whenever(articles.findByFeedIdAndGuid(any(), any())).thenReturn(null)
        whenever(articles.save(any<timesupapi.articles.ArticleEntity>())).thenAnswer { it.getArgument(0) }
        service.ingest(feed)
        verify(fetcher).getJson(eq("https://example.social/users/alice/outbox?page=true"), anyOrNull(), anyOrNull())
        verify(articles).save(any<timesupapi.articles.ArticleEntity>())
    }

    @Test
    fun noteStringObjectIsFetchedAndSaved() {
        val outbox = """{"type":"OrderedCollection","orderedItems":[{"type":"Create",""" +
            """"object":"https://example.social/users/alice/statuses/7"}]}"""
        val note = """{"type":"Note","id":"https://example.social/users/alice/statuses/7",""" +
            """"url":"https://example.social/@alice/7","published":"2026-12-01T09:00:00Z","content":"<p>by ref</p>"}"""
        whenever(resolver.fetchActor(ACTOR_URL)).thenReturn(actor)
        whenever(sync.meta(feed.id!!)).thenReturn(Pair(null, null))
        whenever(
            fetcher.getJson(eq(OUTBOX_URL), anyOrNull(), anyOrNull()),
        ).thenReturn(FetchedJson(200, outbox, null, null, OUTBOX_URL))
        whenever(
            fetcher.getJson(eq("https://example.social/users/alice/statuses/7"), anyOrNull(), anyOrNull()),
        ).thenReturn(FetchedJson(200, note, null, null, OUTBOX_URL))
        whenever(articles.findByFeedIdAndGuid(any(), any())).thenReturn(null)
        whenever(articles.save(any<timesupapi.articles.ArticleEntity>())).thenAnswer { it.getArgument(0) }
        service.ingest(feed)
        verify(articles).save(any<timesupapi.articles.ArticleEntity>())
        assertEquals(OUTBOX_URL, actor.outboxUrl)
    }

    @Test
    fun linkedFirstPageFetchFailureFallsBackToInlineBody() {
        whenever(resolver.fetchActor(ACTOR_URL)).thenReturn(actor)
        whenever(sync.meta(feed.id!!)).thenReturn(Pair(null, null))
        val linked = """{"type":"OrderedCollection","first":"https://example.social/users/alice/outbox?page=true"}"""
        whenever(
            fetcher.getJson(eq(OUTBOX_URL), anyOrNull(), anyOrNull()),
        ).thenReturn(FetchedJson(200, linked, null, null, OUTBOX_URL))
        whenever(fetcher.getJson(eq("https://example.social/users/alice/outbox?page=true"), anyOrNull(), anyOrNull()))
            .thenThrow(IllegalStateException("HTTP 500"))
        service.ingest(feed)
        verify(sync).saveOk(feed.id!!, null, null)
        verify(sync, never()).saveError(any(), any())
    }

    @Test
    fun linkedFirstPageNullBodyFallsBackToInlineBody() {
        whenever(resolver.fetchActor(ACTOR_URL)).thenReturn(actor)
        whenever(sync.meta(feed.id!!)).thenReturn(Pair(null, null))
        val linked = """{"type":"OrderedCollection","first":"https://example.social/users/alice/outbox?page=true"}"""
        whenever(
            fetcher.getJson(eq(OUTBOX_URL), anyOrNull(), anyOrNull()),
        ).thenReturn(FetchedJson(200, linked, null, null, OUTBOX_URL))
        whenever(fetcher.getJson(eq("https://example.social/users/alice/outbox?page=true"), anyOrNull(), anyOrNull()))
            .thenReturn(FetchedJson(200, null, null, null, OUTBOX_URL))
        service.ingest(feed)
        verify(sync).saveOk(feed.id!!, null, null)
    }
}
