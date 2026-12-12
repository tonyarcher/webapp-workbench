package timesupapi.jobs

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.transaction.support.AbstractPlatformTransactionManager
import org.springframework.transaction.support.DefaultTransactionStatus
import org.springframework.transaction.support.SimpleTransactionStatus
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.Optional
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

@ExtendWith(MockitoExtension::class)
class JobRunRecorderTest {
    @Mock
    lateinit var repo: JobStatusRepo

    private val now: Instant = Instant.parse("2026-12-10T12:00:00Z")
    private val recorder by lazy {
        JobRunRecorder(repo, fakeTxManager()).also { it.clock = Clock.fixed(now, ZoneOffset.UTC) }
    }

    private fun fakeTxManager() = object : AbstractPlatformTransactionManager() {
        override fun doGetTransaction(): Any = SimpleTransactionStatus()

        override fun doBegin(transaction: Any, definition: org.springframework.transaction.TransactionDefinition) = Unit

        override fun doCommit(status: DefaultTransactionStatus) = Unit

        override fun doRollback(status: DefaultTransactionStatus) = Unit
    }

    private fun row(paused: Boolean = false, failures: Int = 0) = JobStatusEntity(
        jobId = "job-a",
        paused = paused,
        consecutiveFailures = failures,
    )

    @Test
    fun successfulRunRecordsFinishAndClearsFailures() {
        val existing = row(failures = 3)
        whenever(repo.findById("job-a")).thenReturn(Optional.of(existing))
        var ran = false

        recorder.runJob("job-a") { ran = true }

        assertTrue(ran)
        assertEquals("success", existing.lastResult)
        assertEquals(0, existing.consecutiveFailures)
        assertEquals(now, existing.lastFinishedAt)
        verify(repo).save(existing)
    }

    @Test
    fun failedRunRecordsErrorTruncatedAndRethrows() {
        val existing = row()
        whenever(repo.findById("job-a")).thenReturn(Optional.of(existing))

        assertFailsWith<IllegalStateException> {
            recorder.runJob("job-a") { throw IllegalStateException("x".repeat(500)) }
        }

        assertEquals("failure", existing.lastResult)
        assertEquals(1, existing.consecutiveFailures)
        assertTrue(existing.lastError!!.length <= 200)
    }

    @Test
    fun pausedJobSkipsTheBlock() {
        whenever(repo.findById("job-a")).thenReturn(Optional.of(row(paused = true)))
        var ran = false

        recorder.runJob("job-a") { ran = true }

        assertFalse(ran)
        verify(repo, never()).save(any())
    }

    @Test
    fun unknownJobIsNotPausedAndCreatesRowOnSuccess() {
        whenever(repo.findById("job-a")).thenReturn(Optional.empty())
        whenever(repo.save(any<JobStatusEntity>())).thenAnswer { it.getArgument<JobStatusEntity>(0) }

        recorder.runJob("job-a") { }

        verify(repo).save(any())
    }

    @Test
    fun respectPauseFalseRunsEvenWhenPaused() {
        whenever(repo.findById("job-a")).thenReturn(Optional.of(row(paused = true)))
        whenever(repo.save(any<JobStatusEntity>())).thenAnswer { it.getArgument<JobStatusEntity>(0) }
        var ran = false

        recorder.runJob("job-a", respectPause = false) { ran = true }

        assertTrue(ran)
    }

    @Test
    fun failureMessageStripsUrls() {
        val existing = row()
        whenever(repo.findById("job-a")).thenReturn(Optional.of(existing))

        assertFailsWith<IllegalStateException> {
            recorder.runJob("job-a") { throw IllegalStateException("GET https://secret.example/x?token=1 failed") }
        }

        assertTrue(existing.lastError!!.contains("<url>"), existing.lastError!!)
        assertFalse(existing.lastError!!.contains("secret.example"))
    }

    @Test
    fun statusSaveFailureDoesNotMaskJobOutcome() {
        whenever(repo.findById("job-a")).thenReturn(Optional.of(row()))
        whenever(repo.save(any<JobStatusEntity>())).thenThrow(
            org.springframework.dao.DataAccessResourceFailureException("db down"),
        )
        var ran = false

        recorder.runJob("job-a") { ran = true }

        assertTrue(ran)
    }

    @Test
    fun setPausedCreatesRowForUnknownJob() {
        whenever(repo.findById("job-a")).thenReturn(Optional.empty())
        val saved = org.mockito.kotlin.argumentCaptor<JobStatusEntity>()
        whenever(repo.save(any<JobStatusEntity>())).thenAnswer { it.getArgument<JobStatusEntity>(0) }

        recorder.setPaused("job-a", true)

        verify(repo).save(saved.capture())
        assertTrue(saved.firstValue.paused)
    }

    @Test
    fun nullRecorderRunsBlockDirectly() {
        val none: JobRunRecorder? = null
        var ran = false

        none.runJob("job-a") { ran = true }

        assertTrue(ran)
    }

    @Test
    fun isPausedReflectsRowState() {
        whenever(repo.findById("job-a")).thenReturn(Optional.of(row(paused = true)))
        assertTrue(recorder.isPaused("job-a"))
        whenever(repo.findById("job-a")).thenReturn(Optional.of(row(paused = false)))
        assertFalse(recorder.isPaused("job-a"))
        whenever(repo.findById("job-a")).thenReturn(Optional.empty())
        assertFalse(recorder.isPaused("job-a"))
    }

    @Test
    fun setPausedUpdatesExistingRow() {
        val existing = row(paused = true)
        whenever(repo.findById("job-a")).thenReturn(Optional.of(existing))
        whenever(repo.save(any<JobStatusEntity>())).thenAnswer { it.getArgument<JobStatusEntity>(0) }

        recorder.setPaused("job-a", false)

        assertFalse(existing.paused)
    }

    @Test
    fun failureWithoutMessageSanitizesToClassNameOnly() {
        val existing = row()
        whenever(repo.findById("job-a")).thenReturn(Optional.of(existing))

        assertFailsWith<IllegalStateException> {
            recorder.runJob("job-a") { throw IllegalStateException() }
        }

        assertEquals("IllegalStateException: ", existing.lastError)
    }
}
