package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.jobs.JobRunRecorder
import timesupapi.jobs.JobStatusRepo
import timesupapi.platform.ApiException
import timesupapi.policy.AuditService
import timesupapi.silo.PublishStatus
import timesupapi.silo.SiloInterestPublisher
import java.time.Instant
import java.util.Optional
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

@ExtendWith(MockitoExtension::class)
class AdminInterestOpsServiceTest {
    @Mock lateinit var batches: ImportBatchRepo

    @Mock lateinit var sources: SourceRepo

    @Mock lateinit var cache: ResolutionCacheRepo

    @Mock lateinit var jobRows: JobStatusRepo

    @Mock lateinit var recorder: JobRunRecorder

    @Mock lateinit var flags: InterestFlagsService

    @Mock lateinit var lane: PromotionLaneService

    @Mock lateinit var importJob: InterestImportJob

    @Mock lateinit var resolutionJob: ResolutionJob

    @Mock lateinit var audit: AuditService

    @Mock lateinit var publisher: SiloInterestPublisher

    private val resolution = ResolutionService(mock(), mock(), mock())
    private val projections by lazy {
        AdminInterestOpsProjections(
            batches, sources, cache, jobRows, flags, lane, resolutionJob, resolution, publisher,
        )
    }
    private val service by lazy {
        AdminInterestOpsService(batches, recorder, lane, importJob, audit, projections, publisher)
    }
    private val userId = UUID.randomUUID()
    private val batchId = UUID.randomUUID()

    private fun batch(state: String = "running", owner: UUID = userId, pending: Int = 7) = ImportBatchEntity(
        id = batchId, userId = owner, fingerprint = "abcdef0123456789", state = state,
        parsed = 10, resolved = 2, discovered = 1, failed = 0, pending = pending,
        createdAt = Instant.parse("2026-12-13T00:00:00Z"), updatedAt = Instant.parse("2026-12-13T01:00:00Z"),
    )

    private fun stubFlags() {
        whenever(flags.flags()).thenReturn(
            InterestFlags(true, true, true, true, true, 20, 500),
        )
    }

    private fun stubBatchDeps() {
        whenever(batches.findByUserIdOrderByCreatedAtDesc(userId)).thenReturn(listOf(batch()))
        whenever(batches.countByUserIdAndCreatedAtAfter(eq(userId), any<Instant>())).thenReturn(3L)
    }

    private fun stubResolverDeps() {
        whenever(sources.countDueUnresolved(any<Instant>())).thenReturn(4L)
        whenever(cache.count()).thenReturn(10L)
        whenever(cache.countByHostIsNotNull()).thenReturn(6L)
        whenever(cache.countByFeedUrlsIsNotNull()).thenReturn(5L)
        whenever(cache.countDueRetries(any<Instant>())).thenReturn(1L)
        whenever(jobRows.findById("resolution")).thenReturn(Optional.empty())
        whenever(resolutionJob.isRunning()).thenReturn(false)
        whenever(resolutionJob.batchSize).thenReturn(10)
    }

    private fun stubLaneDeps(builtAt: Long) {
        whenever(lane.cached(userId)).thenReturn(
            LaneResult(
                builtAt,
                listOf(
                    LaneRow("a1", "One", 1.0, "matched interest: Tech"),
                    LaneRow("a2", "Two", 2.0, "followed source: Reuters"),
                    LaneRow("a3", "Three", 3.0, "matched interest: Tech"),
                ),
            ),
        )
        whenever(publisher.lastPublish(userId)).thenReturn(PublishStatus(builtAt, true))
    }

    @Test
    fun opsProjectsBatchesResolverPromotionAndBudgets() {
        stubBatchDeps()
        stubResolverDeps()
        stubFlags()
        stubLaneDeps(Instant.parse("2026-12-14T00:00:00Z").toEpochMilli())

        val ops = service.ops(userId)

        val row = ops.batches.single()
        assertEquals("abcdef012345", row.fingerprintPrefix)
        assertEquals("running", row.state)
        assertEquals(7, row.pending)
        assertEquals(4L, ops.resolver.pendingSources)
        assertEquals(6L, ops.resolver.cacheWithHost)
        assertEquals(10, ops.resolver.batchSize)
        assertEquals(3, ops.promotion.rowCount)
        assertEquals(2, ops.promotion.reasonCounts["matched interest"])
        assertEquals(1, ops.promotion.reasonCounts["followed source"])
        assertEquals(true, ops.promotion.lastPublishOk)
        assertEquals(3L, ops.budgets.importsToday)
        assertEquals(20, ops.budgets.maxImportsPerDay)
    }

    @Test
    fun pauseRunningBatchSetsPausedAndAudits() {
        val row = batch()
        whenever(batches.findById(batchId)).thenReturn(Optional.of(row))

        service.setBatchPaused(userId, batchId, true)

        assertEquals("paused", row.state)
        verify(audit).record(eq(userId), eq("admin.interests.importPause"), eq("batch=$batchId"))
    }

    @Test
    fun pauseNonRunningBatchIsRejected() {
        whenever(batches.findById(batchId)).thenReturn(Optional.of(batch(state = "done")))
        assertFailsWith<ApiException> { service.setBatchPaused(userId, batchId, true) }
    }

    @Test
    fun resumePausedBatchEnqueuesImportAndAudits() {
        val row = batch(state = "paused")
        whenever(batches.findById(batchId)).thenReturn(Optional.of(row))

        service.setBatchPaused(userId, batchId, false)

        assertEquals("running", row.state)
        verify(importJob).enqueue(eq(batchId))
        verify(audit).record(eq(userId), eq("admin.interests.importResume"), eq("batch=$batchId"))
    }

    @Test
    fun otherUsersBatchIsNotFound() {
        whenever(batches.findById(batchId)).thenReturn(Optional.of(batch(owner = UUID.randomUUID())))
        assertFailsWith<ApiException> { service.setBatchPaused(userId, batchId, true) }
    }

    @Test
    fun cancelPreviewTokenGatesApply() {
        val row = batch()
        whenever(batches.findById(batchId)).thenReturn(Optional.of(row))

        val preview = service.previewCancel(userId, batchId)

        assertEquals(7, preview.pending)
        assertFailsWith<ApiException> { service.applyCancel(userId, batchId, "wrong-token") }
        assertEquals("running", row.state)
        service.applyCancel(userId, batchId, preview.confirmToken)
        assertEquals("stopped", row.state)
        verify(audit).record(eq(userId), eq("admin.interests.importCancel"), eq("batch=$batchId pending=7"))
    }

    @Test
    fun cancelDoneBatchIsRejected() {
        whenever(batches.findById(batchId)).thenReturn(Optional.of(batch(state = "done")))
        assertFailsWith<ApiException> { service.previewCancel(userId, batchId) }
    }

    @Test
    fun resolverPauseDelegatesToRecorderAndAudits() {
        service.setResolverPaused(userId, true)
        verify(recorder).setPaused(eq("resolution"), eq(true))
        verify(audit).record(eq(userId), eq("admin.interests.resolverPause"), eq("job=resolution"))
    }

    @Test
    fun rebuildPromotionInvalidatesBuildsAndAudits() {
        stubFlags()
        whenever(lane.build(userId)).thenReturn(
            LaneResult(1000L, listOf(LaneRow("a1", "One", 1.0, "matched interest"))),
        )
        whenever(publisher.lastPublish(userId)).thenReturn(null)

        val promotion = service.rebuildPromotion(userId)

        assertEquals(1, promotion.rowCount)
        verify(lane).invalidate(eq(userId))
        verify(audit).record(eq(userId), eq("admin.interests.promotionRebuild"), eq("rows=1"))
    }

    @Test
    fun resumeRunningBatchIsRejected() {
        whenever(batches.findById(batchId)).thenReturn(Optional.of(batch()))
        assertFailsWith<ApiException> { service.setBatchPaused(userId, batchId, false) }
    }

    @Test
    fun missingBatchIsNotFound() {
        whenever(batches.findById(batchId)).thenReturn(Optional.empty())
        assertFailsWith<ApiException> { service.previewCancel(userId, batchId) }
    }

    @Test
    fun cancelPausedBatchStopsIt() {
        val row = batch(state = "paused")
        whenever(batches.findById(batchId)).thenReturn(Optional.of(row))

        val preview = service.previewCancel(userId, batchId)
        service.applyCancel(userId, batchId, preview.confirmToken)

        assertEquals("stopped", row.state)
    }

    @Test
    fun promotionOpsWhenNothingCachedOrPublished() {
        stubFlags()
        whenever(lane.cached(userId)).thenReturn(null)
        whenever(publisher.lastPublish(userId)).thenReturn(null)

        val promotion = projections.promotionOps(userId, Instant.parse("2026-12-14T00:00:00Z"))

        assertEquals(0, promotion.rowCount)
        assertEquals(null, promotion.cachedBuiltAt)
        assertEquals(null, promotion.cacheAgeMs)
        assertEquals(null, promotion.lastPublishOk)
    }

    @Test
    fun resumeEnqueueWaitsForTransactionCommit() {
        val row = batch(state = "paused")
        whenever(batches.findById(batchId)).thenReturn(Optional.of(row))
        org.springframework.transaction.support.TransactionSynchronizationManager.initSynchronization()
        try {
            service.setBatchPaused(userId, batchId, false)
            verify(importJob, never()).enqueue(eq(batchId))
            val syncs = org.springframework.transaction.support.TransactionSynchronizationManager.getSynchronizations()
            syncs.forEach { it.afterCommit() }
        } finally {
            org.springframework.transaction.support.TransactionSynchronizationManager.clearSynchronization()
        }
        verify(importJob).enqueue(eq(batchId))
    }

    @Test
    fun opsWithExistingResolverJobRow() {
        stubBatchDeps()
        stubResolverDeps()
        stubFlags()
        stubLaneDeps(Instant.parse("2026-12-14T00:00:00Z").toEpochMilli())
        val job = timesupapi.jobs.JobStatusEntity(jobId = "resolution")
        job.paused = true
        job.lastFinishedAt = Instant.parse("2026-12-14T01:00:00Z")
        job.lastDurationMs = 42L
        job.lastError = "boom"
        job.consecutiveFailures = 2
        whenever(jobRows.findById("resolution")).thenReturn(Optional.of(job))

        val ops = service.ops(userId)

        assertEquals(true, ops.resolver.paused)
        assertEquals(42L, ops.resolver.lastDurationMs)
        assertEquals("boom", ops.resolver.lastError)
        assertEquals(2, ops.resolver.consecutiveFailures)
    }

    @Test
    fun resolverResumeDelegatesToRecorderAndAudits() {
        service.setResolverPaused(userId, false)
        verify(recorder).setPaused(eq("resolution"), eq(false))
        verify(audit).record(eq(userId), eq("admin.interests.resolverResume"), eq("job=resolution"))
    }

    @Test
    fun rebuildPromotionWithoutPublisherSkipsPublish() {
        stubFlags()
        whenever(lane.build(userId)).thenReturn(
            LaneResult(1000L, listOf(LaneRow("a1", "One", 1.0, "matched interest"))),
        )
        whenever(publisher.lastPublish(userId)).thenReturn(null)
        val noPublisher = AdminInterestOpsService(
            batches,
            recorder,
            lane,
            importJob,
            audit,
            projections,
            null,
        )

        val promotion = noPublisher.rebuildPromotion(userId)

        assertEquals(1, promotion.rowCount)
    }
}
