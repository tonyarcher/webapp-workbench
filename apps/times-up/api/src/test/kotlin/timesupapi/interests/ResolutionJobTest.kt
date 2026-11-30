package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.never
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

@ExtendWith(MockitoExtension::class)
class ResolutionJobTest {
    @Mock
    lateinit var sources: SourceRepo

    @Mock
    lateinit var resolver: ResolutionService

    @Mock
    lateinit var cache: ResolutionCacheRepo

    @Mock
    lateinit var flags: InterestFlagsService

    @Mock
    lateinit var batches: ImportBatchService

    @Mock
    lateinit var actionLog: InterestActionLogService

    private val now = Instant.parse("2026-11-28T12:00:00Z")

    private fun job(): ResolutionJob = ResolutionJob(sources, resolver, cache, flags, batches, actionLog).also {
        it.clock = Clock.fixed(now, ZoneOffset.UTC)
    }

    @Test
    fun `tick processes a bounded batch`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        val rows = (1..15).map { SourceEntity(userId = uuid(), label = "Source $it", key = "source-$it") }
        whenever(sources.findDueUnresolved(now)).thenReturn(rows)
        whenever(cache.findByLabelKey(any())).thenReturn(null)
        whenever(sources.findByKeyIn(any())).thenReturn(emptyList())
        whenever(resolver.resolve(any())).thenAnswer { ResolutionOutcome("publisher.example", 0.7, null) }
        val job = job()
        job.batchSize = 10

        assertEquals(10, job.tick())
        verify(resolver, times(10)).resolve(any())
    }

    @Test
    fun `stopped import batches are skipped`() {
        val batchId = UUID.randomUUID()
        val row = SourceEntity(userId = uuid(), label = "Reuters", key = "reuters", batchId = batchId)
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.findDueUnresolved(now)).thenReturn(listOf(row))
        whenever(batches.status(row.userId, batchId)).thenReturn(
            ImportBatchEntity(id = batchId, userId = row.userId, state = "stopped"),
        )

        assertEquals(0, job().tick())
        verifyNoInteractions(resolver)
        verify(cache, never()).findByLabelKey(any())
    }

    @Test
    fun `running batch progress refreshes after resolution`() {
        val batchId = UUID.randomUUID()
        val row = SourceEntity(userId = uuid(), label = "Reuters", key = "reuters", batchId = batchId)
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.findDueUnresolved(now)).thenReturn(listOf(row))
        whenever(batches.status(row.userId, batchId)).thenReturn(
            ImportBatchEntity(id = batchId, userId = row.userId, state = "running"),
        )
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(sources.findByKeyIn(listOf("reuters"))).thenReturn(listOf(row))
        whenever(resolver.resolve("reuters")).thenReturn(ResolutionOutcome("reuters.com", 0.7, null))

        assertEquals(1, job().tick())
        verify(batches).refresh(batchId)
        verify(actionLog).record(eq(row.userId), eq("resolution"), eq(1), eq(1), any())
    }

    @Test
    fun `retry due time is persisted on each source candidate`() {
        val row = SourceEntity(userId = uuid(), label = "Reuters", key = "reuters")
        val retryAt = now.plus(Duration.ofMinutes(5))
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.findDueUnresolved(now)).thenReturn(listOf(row))
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(sources.findByKeyIn(listOf("reuters"))).thenReturn(listOf(row))
        whenever(resolver.resolve("reuters")).thenReturn(ResolutionOutcome(null, 0.0, retryAt))

        job().tick()

        assertEquals(retryAt, row.nextAttemptAt)
        assertEquals(false, row.resolved)
    }

    @Test
    fun `destroy stops future ticks`() {
        val job = job()
        assertFalse(job.isRunning())
        job.destroy()

        assertEquals(0, job.tick())
        assertFalse(job.isRunning())
        assertTrue(job.worker.isShutdown)
        verifyNoInteractions(sources, resolver, cache)
    }

    @Test
    fun `cache hit updates source without network`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        val row = SourceEntity(id = uuid(), userId = uuid(), label = "Reuters", key = "reuters")
        whenever(sources.findDueUnresolved(now)).thenReturn(listOf(row))
        whenever(cache.findByLabelKey("reuters")).thenReturn(
            ResolutionCacheEntity(
                labelKey = "reuters",
                host = "reuters.com",
                confidence = 0.7,
                feedUrls = "https://reuters.com/feed",
            ),
        )
        whenever(sources.findByKeyIn(listOf("reuters"))).thenReturn(listOf(row))

        job().tick()

        assertTrue(row.resolved)
        assertEquals("reuters.com", row.host)
        verify(resolver, never()).resolve(any())
    }

    @Test
    fun `backoff timestamp skips hot retry`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        val row = SourceEntity(userId = uuid(), label = "Reuters", key = "reuters")
        whenever(sources.findDueUnresolved(now)).thenReturn(listOf(row))
        whenever(cache.findByLabelKey("reuters")).thenReturn(
            ResolutionCacheEntity(
                labelKey = "reuters",
                host = null,
                nextAttemptAt = now.plus(Duration.ofMinutes(5)),
            ),
        )

        job().tick()

        assertFalse(row.resolved)
        verify(resolver, never()).resolve(any())
    }

    @Test
    fun `overlapping ticks are single flight`() {
        val (entered, release) = stubBlockingResolution()
        val job = job()
        val executor = Executors.newSingleThreadExecutor()
        val first = executor.submit(job::tick)
        try {
            assertTrue(entered.await(2, TimeUnit.SECONDS))
            assertTrue(job.isRunning())
            assertEquals(0, job.tick())
            job.destroy()
            assertFalse(job.isRunning())
            release.countDown()
            assertEquals(0, first.get(2, TimeUnit.SECONDS))
        } finally {
            release.countDown()
            executor.shutdownNow()
            job.destroy()
        }
    }

    @Test
    fun `destroy during a request prevents applying the result`() {
        val row = SourceEntity(userId = uuid(), label = "Reuters", key = "reuters")
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.findDueUnresolved(now)).thenReturn(listOf(row))
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        lateinit var job: ResolutionJob
        whenever(resolver.resolve("reuters")).thenAnswer {
            job.destroy()
            ResolutionOutcome("reuters.com", 0.7, null)
        }
        job = job()

        assertEquals(0, job.tick())
        verify(sources, never()).saveAll(any<List<SourceEntity>>())
    }

    @Test
    fun `due cached hosts retry feed discovery without an unresolved source`() {
        val cached = ResolutionCacheEntity(labelKey = "reuters", host = "reuters.com", feedUrls = null)
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.findDueUnresolved(now)).thenReturn(emptyList())
        whenever(cache.findDueWithoutRetry()).thenReturn(listOf(cached))
        whenever(cache.findByLabelKey("reuters")).thenReturn(cached)
        whenever(resolver.resolve("reuters")).thenReturn(ResolutionOutcome("reuters.com", 0.7, null))

        assertEquals(1, job().tick())
        verify(resolver).resolve("reuters")
    }

    @Test
    fun `disabled resolution skips direct and scheduled ticks`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, false, true, true))
        val job = job()

        job.scheduledTick()
        assertEquals(0, job.tick())
        verifyNoInteractions(sources, resolver, cache)
        job.destroy()
    }

    @Test
    fun `scheduled ticks run once on the dedicated worker`() {
        val (entered, release) = stubBlockingResolution()
        val job = job()
        try {
            job.scheduledTick()
            job.scheduledTick()
            assertTrue(entered.await(2, TimeUnit.SECONDS))
            release.countDown()
            job.worker.submit {}.get(2, TimeUnit.SECONDS)
            verify(resolver, times(1)).resolve("reuters")
        } finally {
            release.countDown()
            job.destroy()
        }
    }

    @Test
    fun `rejected scheduled work leaves the job usable for shutdown`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        val job = job()
        job.worker.shutdownNow()

        job.scheduledTick()
        job.destroy()
        verifyNoInteractions(sources, resolver, cache)
    }

    @Test
    fun `due query excludes skipped and future source rows`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.findDueUnresolved(now)).thenReturn(emptyList())

        assertEquals(0, job().tick())
        verify(sources).findDueUnresolved(now)
        verifyNoInteractions(resolver)
    }

    @Test
    fun `batch cache backoff filters labels before selection`() {
        val row = SourceEntity(userId = uuid(), label = "Reuters", key = "reuters")
        val cached = ResolutionCacheEntity(labelKey = "reuters", nextAttemptAt = now.plusSeconds(60))
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.findDueUnresolved(now)).thenReturn(listOf(row))
        whenever(cache.findByLabelKeyIn(listOf("reuters"))).thenReturn(listOf(cached))

        assertEquals(0, job().tick())
        verifyNoInteractions(resolver)
        verify(cache, never()).findByLabelKey(any())
    }

    @Test
    fun `due retry cache contributes work without a source row`() {
        val cached = ResolutionCacheEntity(labelKey = "reuters", host = "reuters.com", nextAttemptAt = now)
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.findDueUnresolved(now)).thenReturn(emptyList())
        whenever(cache.findDueBefore(now)).thenReturn(listOf(cached))
        whenever(cache.findByLabelKey("reuters")).thenReturn(cached)
        whenever(resolver.resolve("reuters")).thenReturn(ResolutionOutcome("reuters.com", 0.7, null))

        assertEquals(1, job().tick())
        verify(resolver).resolve("reuters")
    }

    @Test
    fun `resolver failure writes no source state`() {
        val row = SourceEntity(userId = uuid(), label = "Reuters", key = "reuters")
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.findDueUnresolved(now)).thenReturn(listOf(row))
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(resolver.resolve("reuters")).thenThrow(IllegalStateException("timeout"))

        assertEquals(0, job().tick())
        verify(sources, never()).saveAll(any<List<SourceEntity>>())
    }

    @Test
    fun `stop breaks the remaining batch loop`() {
        val rows = listOf(
            SourceEntity(userId = uuid(), label = "One", key = "one"),
            SourceEntity(userId = uuid(), label = "Two", key = "two"),
        )
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.findDueUnresolved(now)).thenReturn(rows)
        whenever(cache.findByLabelKey("one")).thenReturn(null)
        lateinit var job: ResolutionJob
        whenever(resolver.resolve("one")).thenAnswer {
            job.destroy()
            ResolutionOutcome("one.example", 0.7, null)
        }
        job = job()

        assertEquals(0, job.tick())
        verify(resolver, never()).resolve("two")
    }

    private fun stubBlockingResolution(): Pair<CountDownLatch, CountDownLatch> {
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val row = SourceEntity(userId = uuid(), label = "Reuters", key = "reuters")
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.findDueUnresolved(now)).thenReturn(listOf(row))
        whenever(cache.findByLabelKey("reuters")).thenReturn(null)
        whenever(resolver.resolve("reuters")).thenAnswer {
            entered.countDown()
            release.await()
            ResolutionOutcome("reuters.com", 0.7, null)
        }
        return entered to release
    }

    private fun uuid(): java.util.UUID = java.util.UUID.randomUUID()
}
