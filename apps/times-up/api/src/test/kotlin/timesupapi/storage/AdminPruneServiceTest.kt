package timesupapi.storage

import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.data.domain.Pageable
import org.springframework.transaction.support.TransactionTemplate
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleMaintenanceRepo
import timesupapi.articles.ArticleRepo
import timesupapi.platform.MAX_ARTICLES_PER_FEED
import timesupapi.policy.AuditService
import timesupapi.usage.UsagePruner
import java.time.Instant
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

private class FakeColdRow(override val articleId: String, override val storageKey: String) : ArticleBodyRepo.ColdRow

private class FakeOffloadRow(override val articleId: String, override val contentHtml: String?) :
    ArticleBodyRepo.OffloadRow

private class FakeExcerptRow(override val id: String, override val excerpt: String) : ArticleRepo.ExcerptRow

class AdminPruneServiceTest {
    private val config = BodyObjectStoreConfig(bucket = "b")
    private val bodies: ArticleBodyRepo = mock()
    private val articles: ArticleRepo = mock()
    private val purge: BodyPurgeService = mock()
    private val bodyOffload: BodyOffloadService = mock()
    private val excerptOffload: ExcerptOffloadService = mock()
    private val usagePruner: UsagePruner = mock()
    private val maintenance: ArticleMaintenanceRepo = mock()
    private val objectClient: BodyObjectClient = mock()
    private val audit: AuditService = mock()
    private val transactions: TransactionTemplate = mock()
    private val userId: UUID = UUID.randomUUID()
    private val service = AdminPruneService(
        config,
        bodies,
        articles,
        purge,
        bodyOffload,
        excerptOffload,
        audit,
    )
    private val housekeeping = AdminPruneHousekeepingService(
        config,
        bodies,
        articles,
        usagePruner,
        maintenance,
        objectClient,
        audit,
        transactions,
    )

    @Test
    fun previewsAndAppliesBodyPurge() {
        whenever(bodies.purgeCandidates(any(), any<Pageable>())).thenReturn(
            listOf(FakeColdRow("a", "k1"), FakeColdRow("b", "k2")),
        )
        val preview = service.previewBodies()
        assertEquals(2L, preview.candidates)
        assertFalse(preview.truncated)
        whenever(purge.purgeOld()).thenReturn(7)
        val applied = service.applyBodies(userId)
        assertEquals(7L, applied.applied)
        verify(audit).record(userId, "admin.prune.bodies", "purged=7")
    }

    @Test
    fun previewsAndAppliesOffload() {
        whenever(bodyOffload.cutoff()).thenReturn(Instant.now())
        whenever(bodies.offloadCandidates(any(), any<Pageable>())).thenReturn(
            listOf(FakeOffloadRow("a", "0123456789"), FakeOffloadRow("b", "short")),
        )
        val preview = service.previewOffload()
        assertEquals(2L, preview.candidates)
        assertEquals(15L, preview.estBytes)
        whenever(bodyOffload.runBatch()).thenReturn(5)
        assertEquals(5L, service.applyOffload(userId).applied)
        verify(audit).record(userId, "admin.prune.offload", "moved=5")
    }

    @Test
    fun previewsAndAppliesExcerpts() {
        whenever(articles.excerptOffloadCandidates(any(), any<Pageable>())).thenReturn(
            listOf(FakeExcerptRow("a", "12345"), FakeExcerptRow("b", "123")),
        )
        val preview = service.previewExcerpts()
        assertEquals(2L, preview.candidates)
        assertEquals(8L, preview.estBytes)
        whenever(excerptOffload.runBatch()).thenReturn(3)
        assertEquals(3L, service.applyExcerpts(userId).applied)
        verify(audit).record(userId, "admin.prune.excerpts", "moved=3")
    }

    @Test
    fun previewsAndAppliesUsage() {
        whenever(usagePruner.countStale()).thenReturn(42L)
        assertEquals(42L, housekeeping.previewUsage().candidates)
        whenever(usagePruner.prune()).thenReturn(42)
        assertEquals(42L, housekeeping.applyUsage(userId).applied)
        verify(audit).record(userId, "admin.prune.usage", "removed=42")
    }

    @Test
    fun previewsAndAppliesRetention() {
        whenever(articles.countOverflowBeyond(eq(MAX_ARTICLES_PER_FEED))).thenReturn(123L)
        assertEquals(123L, housekeeping.previewRetention().candidates)
        val f1 = UUID.randomUUID()
        val f2 = UUID.randomUUID()
        whenever(articles.feedIdsOverflowing(eq(MAX_ARTICLES_PER_FEED), any<Pageable>())).thenReturn(listOf(f1, f2))
        val applied = housekeeping.applyRetention(userId)
        assertEquals(123L, applied.applied)
        verify(maintenance).pruneFeed(f1, MAX_ARTICLES_PER_FEED)
        verify(maintenance).pruneFeed(f2, MAX_ARTICLES_PER_FEED)
        verify(audit).record(userId, "admin.prune.retention", "feeds=2 overflow=123")
    }

    /** One known body key (k1), one known excerpt key (k3); k2/k4 orphaned. */
    private fun stubOrphanScan() {
        whenever(objectClient.listKeys("times-up/bodies", 1_000)).thenReturn(listOf("k1", "k2", "k3"))
        whenever(objectClient.listKeys("times-up/excerpts", 1_000)).thenReturn(listOf("k3", "k4"))
        whenever(bodies.findByStorageKeyIn(any())).thenReturn(
            listOf(ArticleBodyEntity(articleId = "a", storageKey = "k1")),
        )
        whenever(articles.findByExcerptKeyIn(any())).thenReturn(
            listOf(ArticleEntity(id = "a9", feedId = UUID.randomUUID(), guid = "g", title = "T", excerptKey = "k3")),
        )
    }

    private fun runTransactionsInline() {
        whenever(bodies.countByStorageKey(any<String>())).thenReturn(0L)
        whenever(articles.countByExcerptKey(any<String>())).thenReturn(0L)
        whenever(transactions.executeWithoutResult(any())).thenAnswer { invocation ->
            @Suppress("UNCHECKED_CAST")
            val callback = invocation.getArgument<
                java.util.function.Consumer<org.springframework.transaction.TransactionStatus>,
                >(
                0,
            )
            callback.accept(mock())
            null
        }
    }

    @Test
    fun orphansPreviewAndApplyBounded() {
        stubOrphanScan()
        runTransactionsInline()
        val preview = housekeeping.previewOrphans()
        assertEquals(2L, preview.candidates)
        assertEquals(listOf("k2", "k4"), preview.sampleKeys)
        val applied = housekeeping.applyOrphans(userId)
        assertEquals(2L, applied.applied)
        verify(objectClient).delete("k2")
        verify(objectClient).delete("k4")
        verify(audit).record(userId, "admin.prune.orphans", "deleted=2")
    }

    @Test
    fun orphanScanWithEmptyStore() {
        whenever(objectClient.listKeys(any(), any())).thenReturn(emptyList())
        val preview = housekeeping.previewOrphans()
        assertEquals(0L, preview.candidates)
        assertEquals(emptyList<String>(), preview.sampleKeys)
    }

    @Test
    fun previewsFlagTruncatedPages() {
        whenever(bodies.purgeCandidates(any(), any<Pageable>())).thenReturn(
            List(1_000) { index -> FakeColdRow("a$index", "k$index") },
        )
        whenever(bodyOffload.cutoff()).thenReturn(Instant.now())
        whenever(bodies.offloadCandidates(any(), any<Pageable>())).thenReturn(
            listOf(FakeOffloadRow("a", null)) + List(999) { index -> FakeOffloadRow("b$index", "x") },
        )
        whenever(articles.excerptOffloadCandidates(any(), any<Pageable>())).thenReturn(
            List(1_000) { index -> FakeExcerptRow("e$index", "x") },
        )
        assertTrue(service.previewBodies().truncated)
        assertTrue(service.previewOffload().truncated)
        assertTrue(service.previewExcerpts().truncated)
        whenever(objectClient.listKeys(any(), any())).thenReturn(List(1_000) { index -> "o$index" })
        whenever(bodies.findByStorageKeyIn(any())).thenReturn(emptyList())
        whenever(articles.findByExcerptKeyIn(any())).thenReturn(emptyList())
        assertTrue(housekeeping.previewOrphans().truncated)
    }

    @Test
    fun orphanApplySkipsKeysGainingReferences() {
        stubOrphanScan()
        runTransactionsInline()
        whenever(bodies.countByStorageKey("k2")).thenReturn(1L)
        whenever(articles.countByExcerptKey("k4")).thenReturn(1L)
        val applied = housekeeping.applyOrphans(userId)
        assertEquals(0L, applied.applied)
        verify(objectClient, never()).delete(any())
        verify(audit).record(userId, "admin.prune.orphans", "deleted=0")
    }

    @Test
    fun orphanPreviewWithBlankPrefixesListsNothing() {
        val blankScoped = AdminPruneHousekeepingService(
            BodyObjectStoreConfig(bucket = "b", prefix = "", excerptPrefix = ""),
            bodies,
            articles,
            usagePruner,
            maintenance,
            objectClient,
            audit,
            transactions,
        )
        val preview = blankScoped.previewOrphans()
        assertEquals(0L, preview.candidates)
        assertEquals(emptyList<String>(), preview.sampleKeys)
    }
}
