package siloapi.library

import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import org.springframework.data.domain.Pageable
import siloapi.articles.ArticleEntity
import siloapi.articles.ArticleRepo
import siloapi.feeds.FeedEntity
import siloapi.feeds.FeedRepo
import siloapi.interests.SourceRefEntity
import siloapi.interests.SourceRefRepo
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class LibraryPrunerTest {
    private val articles: ArticleRepo = mock()
    private val feeds: FeedRepo = mock()
    private val refs: SourceRefRepo = mock()
    private val pruner = LibraryPruner(articles, feeds, refs)
    private val now: Instant = Instant.parse("2026-12-18T12:00:00Z")
    private val cutoff: Instant = now.minus(Duration.ofDays(LibraryPolicy.DEFAULT_RETENTION_DAYS))
    private val feedId: UUID = UUID.fromString("11111111-1111-1111-1111-111111111111")

    init {
        pruner.clock = Clock.fixed(now, ZoneOffset.UTC)
        pruner.retentionDays = LibraryPolicy.DEFAULT_RETENTION_DAYS
        pruner.pruneEmptyFeeds = false
    }

    private fun article(id: String, publishedAt: Instant): ArticleEntity =
        ArticleEntity(id = id, feedId = feedId, title = id, publishedAt = publishedAt)

    private fun feed(id: UUID, addedAt: Instant): FeedEntity =
        FeedEntity(id = id, xmlUrl = "https://example.test/feed.xml", title = "Feed", addedAt = addedAt)

    private fun feedRef(sourceId: String): SourceRefEntity =
        SourceRefEntity(userId = UUID.randomUUID(), sourceKind = "timesup_feed", sourceId = sourceId)

    @Test
    fun `fixed clock cutoff prunes only past boundary and keeps referenced rows`() {
        val old = article("old", cutoff.minusSeconds(1))
        val protectedOld = article("protected", cutoff.minusSeconds(60))
        val boundary = article("boundary", cutoff)
        val oldPage = argumentCaptor<Pageable>()
        whenever(
            articles.findByPublishedAtBeforeOrderByPublishedAtAsc(eq(cutoff), oldPage.capture()),
        ).thenReturn(listOf(old, protectedOld, boundary))
        whenever(
            articles.findByPublishedAtBeforeAndIdNotInOrderByPublishedAtAsc(eq(cutoff), any(), any<Pageable>()),
        ).thenReturn(emptyList())
        whenever(refs.findBySourceIdIn(any<Collection<String>>())).thenReturn(
            listOf(SourceRefEntity(userId = UUID.randomUUID(), sourceKind = "timesup_article", sourceId = "protected")),
        )

        val result = pruner.prune()

        assertEquals(PruneResult(articles = 1, feeds = 0), result)
        assertEquals(LibraryPolicy.PRUNE_BATCH_SIZE, oldPage.firstValue.pageSize)
        val deleted = argumentCaptor<Iterable<ArticleEntity>>()
        verify(articles).deleteAll(deleted.capture())
        assertEquals(listOf("old"), deleted.firstValue.map { it.id })
        verify(articles).flush()
        verify(feeds, never()).deleteAll(any<Iterable<FeedEntity>>())
        assertEquals(now, pruner.stats().lastPrunedAt)
    }

    @Test
    fun `all protected batch makes progress and deletes nothing`() {
        val protectedOld = article("protected", cutoff.minusSeconds(1))
        whenever(
            articles.findByPublishedAtBeforeOrderByPublishedAtAsc(eq(cutoff), any<Pageable>()),
        ).thenReturn(listOf(protectedOld))
        whenever(
            articles.findByPublishedAtBeforeAndIdNotInOrderByPublishedAtAsc(eq(cutoff), any(), any<Pageable>()),
        ).thenReturn(emptyList())
        whenever(refs.findBySourceIdIn(any<Collection<String>>())).thenReturn(
            listOf(SourceRefEntity(userId = UUID.randomUUID(), sourceKind = "timesup_article", sourceId = "protected")),
        )

        val result = pruner.prune()

        assertEquals(PruneResult(articles = 0, feeds = 0), result)
        verify(articles, never()).deleteAll(any<Iterable<ArticleEntity>>())
        verify(feeds, never()).findEmptyAddedBefore(any())
    }

    @Test
    fun `prunes old empty feeds unless referenced by a context`() {
        pruner.pruneEmptyFeeds = true
        val oldFeedId = UUID.fromString("22222222-2222-2222-2222-222222222222")
        val referencedFeedId = UUID.fromString("33333333-3333-3333-3333-333333333333")
        whenever(
            articles.findByPublishedAtBeforeOrderByPublishedAtAsc(eq(cutoff), any<Pageable>()),
        ).thenReturn(emptyList())
        whenever(feeds.findEmptyAddedBefore(cutoff)).thenReturn(
            listOf(feed(oldFeedId, cutoff.minusSeconds(1)), feed(referencedFeedId, cutoff.minusSeconds(2))),
        )
        whenever(refs.findBySourceIdIn(any<Collection<String>>())).thenReturn(
            listOf(feedRef(referencedFeedId.toString())),
        )

        val result = pruner.prune()

        assertEquals(PruneResult(articles = 0, feeds = 1), result)
        val deleted = argumentCaptor<Iterable<FeedEntity>>()
        verify(feeds).deleteAll(deleted.capture())
        assertEquals(listOf(oldFeedId), deleted.firstValue.map { it.id })
        verify(feeds).flush()
    }

    @Test
    fun `prunes feeds with no candidates and keeps a referenced empty feed`() {
        pruner.pruneEmptyFeeds = true
        whenever(
            articles.findByPublishedAtBeforeOrderByPublishedAtAsc(eq(cutoff), any<Pageable>()),
        ).thenReturn(emptyList())
        whenever(feeds.findEmptyAddedBefore(cutoff)).thenReturn(emptyList())
        assertEquals(0, pruner.prune().articles)
        verify(feeds, never()).deleteAll(any<Iterable<FeedEntity>>())

        whenever(feeds.findEmptyAddedBefore(cutoff)).thenReturn(listOf(feed(feedId, cutoff.minusSeconds(1))))
        whenever(refs.findBySourceIdIn(any<Collection<String>>())).thenReturn(
            listOf(feedRef(feedId.toString())),
        )
        assertEquals(0, pruner.prune().feeds)
        verify(feeds, never()).deleteAll(any<Iterable<FeedEntity>>())
    }

    @Test
    fun `stats accumulate totals and record the last run`() {
        val old = article("old", cutoff.minusSeconds(1))
        whenever(refs.findBySourceIdIn(any<Collection<String>>())).thenReturn(emptyList())
        stubOldArticleRun(old)

        pruner.scheduledPrune()
        stubOldArticleRun(old)
        pruner.scheduledPrune()

        val stats = pruner.stats()
        assertEquals(2L, stats.articlesPruned)
        assertEquals(0L, stats.feedsPruned)
        assertEquals(1, stats.lastRunArticles)
        assertEquals(0, stats.lastRunFeeds)
        assertEquals(now, stats.lastPrunedAt)
        assertEquals(LibraryPolicy.DEFAULT_RETENTION_DAYS, stats.articleRetentionDays)
        assertEquals(LibraryPolicy.MAX_ARTICLES, stats.maxArticles)
        assertEquals(LibraryPolicy.MAX_FEEDS, stats.maxFeeds)
        assertFalse(pruner.pruneEmptyFeeds)
        assertTrue(pruner.stats().lastPrunedAt != null)
    }

    @Test
    fun `over-cap library evicts oldest unreferenced articles and keeps protected rows`() {
        val protectedOld = article("protected", cutoff.minusSeconds(10))
        val oldA = article("oldA", cutoff.minusSeconds(20))
        val oldB = article("oldB", cutoff.minusSeconds(30))
        whenever(articles.count()).thenReturn(LibraryPolicy.MAX_ARTICLES + 1)
        whenever(
            articles.findByPublishedAtBeforeOrderByPublishedAtAsc(eq(cutoff), any<Pageable>()),
        ).thenReturn(emptyList())
        whenever(articles.findByOrderByPublishedAtAsc(any<Pageable>())).thenReturn(listOf(protectedOld))
        whenever(
            articles.findByIdNotInOrderByPublishedAtAsc(any<Collection<String>>(), any<Pageable>()),
        ).thenReturn(listOf(oldA, oldB))
        whenever(refs.findBySourceIdIn(any<Collection<String>>())).thenReturn(
            listOf(SourceRefEntity(userId = UUID.randomUUID(), sourceKind = "timesup_article", sourceId = "protected")),
            emptyList(),
        )

        val result = pruner.prune()

        assertEquals(PruneResult(articles = 1, feeds = 0), result)
        val deleted = argumentCaptor<Iterable<ArticleEntity>>()
        verify(articles).deleteAll(deleted.capture())
        assertEquals(listOf("oldA"), deleted.firstValue.map { it.id })
        verify(articles).flush()
    }

    private fun stubOldArticleRun(old: ArticleEntity) {
        whenever(
            articles.findByPublishedAtBeforeOrderByPublishedAtAsc(eq(cutoff), any<Pageable>()),
        ).thenReturn(listOf(old), emptyList())
    }

    @Test
    fun `destroy stops scheduled and direct pruning`() {
        pruner.destroy()

        pruner.scheduledPrune()
        assertEquals(PruneResult(articles = 0, feeds = 0), pruner.prune())

        verifyNoInteractions(articles, feeds, refs)
    }
}
