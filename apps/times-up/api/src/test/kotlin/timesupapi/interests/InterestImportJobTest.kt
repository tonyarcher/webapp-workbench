package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.argThat
import org.mockito.kotlin.doThrow
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import java.util.Optional
import java.util.UUID
import java.util.concurrent.ExecutorService

@ExtendWith(MockitoExtension::class)
class InterestImportJobTest {
    @Mock
    lateinit var repo: ImportBatchRepo

    @Mock
    lateinit var processor: InterestImportProcessor

    @Mock
    lateinit var batches: ImportBatchService

    @Mock
    lateinit var actionLog: InterestActionLogService

    private val userId = UUID.randomUUID()
    private val batchId = UUID.randomUUID()

    @Test
    fun `large imports run in bounded chunks`() {
        val batch = batch((1..201).joinToString("\n") { "topic $it" }, "")
        whenever(repo.findById(batchId)).thenReturn(Optional.of(batch))
        val job = job()

        job.run(batchId)

        verify(processor, times(3)).apply(eq(userId), eq(batchId), any(), any(), any(), any())
        verify(processor).apply(
            eq(userId),
            eq(batchId),
            argThat<List<ParsedLabel>> { labels ->
                labels.size == 1
            },
            any(),
            eq(200),
            eq(0),
        )
        verify(batches).refresh(batchId)
        verify(actionLog).record(eq(userId), eq("import"), eq(201), eq(201), any())
    }

    @Test
    fun `persisted offsets resume without replaying earlier chunks`() {
        val batch = batch((1..201).joinToString("\n") { "topic $it" }, "").apply { topicOffset = 100 }
        whenever(repo.findById(batchId)).thenReturn(Optional.of(batch))

        job().run(batchId)

        verify(processor, times(2)).apply(eq(userId), eq(batchId), any(), any(), any(), any())
        verify(processor).apply(eq(userId), eq(batchId), any(), any(), eq(100), eq(0))
    }

    @Test
    fun `cancellation stops before the next chunk`() {
        val batch = batch((1..201).joinToString("\n") { "topic $it" }, "")
        whenever(repo.findById(batchId)).thenReturn(Optional.of(batch))
        whenever(processor.apply(any(), any(), any(), any(), any(), any())).thenAnswer {
            batch.state = "stopped"
        }

        job().run(batchId)

        verify(processor, times(1)).apply(any(), any(), any(), any(), any(), any())
        verify(batches, never()).refresh(any())
        verifyNoInteractions(actionLog)
    }

    @Test
    fun `destroy prevents future work and non-running batches are ignored`() {
        val job = job()
        job.destroy()
        job.run(batchId)
        verifyNoInteractions(repo, processor, batches, actionLog)

        val other = job()
        val batch = batch("Energy", "").apply { state = "done" }
        whenever(repo.findById(batchId)).thenReturn(Optional.of(batch))
        other.run(batchId)
        verifyNoInteractions(processor, batches, actionLog)
        other.destroy()
    }

    @Test
    fun `source chunks keep their own offset`() {
        val batch = batch("", (1..101).joinToString("\n") { "source $it" })
        whenever(repo.findById(batchId)).thenReturn(Optional.of(batch))

        job().run(batchId)

        verify(processor, times(2)).apply(eq(userId), eq(batchId), any(), any(), eq(0), any())
        verify(processor).apply(
            eq(userId),
            eq(batchId),
            any(),
            argThat<List<ParsedLabel>> { labels ->
                labels.size == 1
            },
            eq(0),
            eq(100),
        )
    }

    @Test
    fun `resume queues persisted running batches`() {
        val executor: ExecutorService = mock()
        val job = job().also { it.worker = executor }
        whenever(repo.findByStateOrderByCreatedAtAsc("running")).thenReturn(listOf(batch("Energy", "")))

        job.resume()

        verify(executor).execute(any())
        job.destroy()
    }

    @Test
    fun `enqueue deduplicates and handles shutdown`() {
        val executor: ExecutorService = mock()
        val job = job().also { it.worker = executor }
        job.enqueue(batchId)
        job.enqueue(batchId)
        verify(executor, times(1)).execute(any())
        job.destroy()
        verify(executor, times(1)).execute(any())
    }

    @Test
    fun `executor rejection does not leak a queued id`() {
        val executor: ExecutorService = mock()
        doThrow(IllegalStateException("shutdown")).whenever(executor).execute(any())
        val job = job().also { it.worker = executor }

        job.enqueue(batchId)

        verify(executor).execute(any())
        job.destroy()
    }

    @Test
    fun `missing and id-less batches stop safely`() {
        whenever(repo.findById(batchId)).thenReturn(Optional.empty())
        val job = job()
        job.run(batchId)
        verifyNoInteractions(processor, batches, actionLog)

        val noId = batch("Energy", "").apply { id = null }
        whenever(repo.findById(batchId)).thenReturn(Optional.of(noId))
        job.run(batchId)
        verifyNoInteractions(processor, batches, actionLog)
        job.destroy()
    }

    @Test
    fun `cancellation during source chunks keeps completed offsets`() {
        val batch = batch("", (1..101).joinToString("\n") { "source $it" })
        whenever(repo.findById(batchId)).thenReturn(Optional.of(batch))
        whenever(processor.apply(any(), any(), any(), any(), any(), any())).thenAnswer { batch.state = "stopped" }

        job().run(batchId)

        verify(processor, times(1)).apply(any(), any(), any(), any(), any(), any())
        verify(batches, never()).refresh(any())
    }

    @Test
    fun `a batch removed mid-run does not complete`() {
        val batch = batch("Energy", "")
        whenever(repo.findById(batchId)).thenReturn(Optional.of(batch), Optional.empty())

        job().run(batchId)

        verify(batches, never()).refresh(any())
        verifyNoInteractions(actionLog)
    }

    private fun job(): InterestImportJob = InterestImportJob(repo, processor, batches, actionLog)

    private fun batch(topics: String, sources: String) = ImportBatchEntity(
        id = batchId,
        userId = userId,
        state = "running",
        parsed = 201,
        topicsText = topics,
        sourcesText = sources,
    )
}
