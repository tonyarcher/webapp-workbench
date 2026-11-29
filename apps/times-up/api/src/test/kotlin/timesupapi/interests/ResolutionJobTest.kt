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
        it.sleeper = {}
        it.limiter = ResolutionRateLimiter({ it.clock.instant() }, 0L, 1_000L, 10)
    }

    @Test
    fun `tick processes a bounded batch`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        val rows = (1..15).map { SourceEntity(userId = uuid(), label = "Source $it", key = "source-$it") }
        whenever(sources.findTop50ByResolvedFalseOrderByCreatedAtAsc()).thenReturn(rows)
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
        whenever(sources.findTop50ByResolvedFalseOrderByCreatedAtAsc()).thenReturn(listOf(row))
        whenever(batches.status(row.userId, batchId)).thenReturn(
            ImportBatchEntity(id = batchId, userId = row.userId, state = "stopped"),
        )

        assertEquals(0, job().tick())
        verifyNoInteractions(resolver, cache)
    }

    @Test
    fun `running batch progress refreshes after resolution`() {
        val batchId = UUID.randomUUID()
        val row = SourceEntity(userId = uuid(), label = "Reuters", key = "reuters", batchId = batchId)
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(sources.findTop50ByResolvedFalseOrderByCreatedAtAsc()).thenReturn(listOf(row))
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
    fun `destroy stops future ticks`() {
        val job = job()
        job.destroy()

        assertEquals(0, job.tick())
        assertFalse(job.isRunning())
        verifyNoInteractions(sources, resolver, cache)
    }

    @Test
    fun `cache hit updates source without network`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        val row = SourceEntity(id = uuid(), userId = uuid(), label = "Reuters", key = "reuters")
        whenever(sources.findTop50ByResolvedFalseOrderByCreatedAtAsc()).thenReturn(listOf(row))
        whenever(cache.findByLabelKey("reuters")).thenReturn(
            ResolutionCacheEntity(labelKey = "reuters", host = "reuters.com", confidence = 0.7),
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
        whenever(sources.findTop50ByResolvedFalseOrderByCreatedAtAsc()).thenReturn(listOf(row))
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

    private fun uuid(): java.util.UUID = java.util.UUID.randomUUID()
}
