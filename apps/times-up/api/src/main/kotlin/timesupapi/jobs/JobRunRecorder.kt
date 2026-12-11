package timesupapi.jobs

import org.springframework.stereotype.Service
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.DefaultTransactionDefinition
import org.springframework.transaction.support.TransactionTemplate
import java.time.Clock
import java.time.Instant

private const val MAX_ERROR_CHARS = 200
private const val NANOS_PER_MILLI = 1_000_000L

/**
 * Q4 scheduled-job recorder: wraps one scheduled tick with persisted
 * start/finish/failure state and the operator pause flag. Status writes
 * run in a REQUIRES_NEW transaction so a failure record survives the
 * rollback of a @Transactional job's own transaction. Pause is honored
 * only when respectPause is set (scheduled entries); operator run-now
 * passes false. Recording failures never mask the job's own exception.
 */
@Service
class JobRunRecorder(private val repo: JobStatusRepo, txManager: PlatformTransactionManager) {
    internal var clock: Clock = Clock.systemUTC()
    private val recordTx = TransactionTemplate(txManager).apply {
        propagationBehavior = DefaultTransactionDefinition.PROPAGATION_REQUIRES_NEW
    }

    fun run(jobId: String, respectPause: Boolean = true, block: () -> Unit) {
        val row = repo.findById(jobId).orElse(null)
        if (respectPause && row?.paused == true) return
        val startedAt = clock.instant()
        val startedNanos = System.nanoTime()
        // runCatching keeps recording complete for every job failure type
        // without a generic catch block; Errors also pass through untouched
        // (recorded only when they are RuntimeExceptions, rethrown either way).
        val failure = runCatching { block() }.exceptionOrNull()
        record(row, jobId, startedAt, startedNanos, failure ?.takeIf { it is RuntimeException } as? RuntimeException)
        if (failure != null) throw failure
    }

    fun isPaused(jobId: String): Boolean = repo.findById(jobId).orElse(null)?.paused == true

    fun setPaused(jobId: String, paused: Boolean) {
        val row = repo.findById(jobId).orElse(null) ?: JobStatusEntity(jobId = jobId)
        row.paused = paused
        row.updatedAt = clock.instant()
        saveQuietly(row)
    }

    private fun record(
        existing: JobStatusEntity?,
        jobId: String,
        startedAt: Instant,
        startedNanos: Long,
        error: Exception?,
    ) {
        val row = existing ?: JobStatusEntity(jobId = jobId)
        row.lastStartedAt = startedAt
        row.lastFinishedAt = clock.instant()
        row.lastDurationMs = (System.nanoTime() - startedNanos) / NANOS_PER_MILLI
        if (error == null) {
            row.lastResult = "success"
            row.consecutiveFailures = 0
            row.lastError = null
        } else {
            row.lastResult = "failure"
            row.consecutiveFailures += 1
            row.lastError = sanitize(error)
        }
        row.updatedAt = clock.instant()
        saveQuietly(row)
    }

    private fun sanitize(error: Exception): String {
        val message = error.message.orEmpty().replace(Regex("https?://\\S+"), "<url>")
        return "${error.javaClass.simpleName}: $message".take(MAX_ERROR_CHARS)
    }

    private fun saveQuietly(row: JobStatusEntity) {
        try {
            recordTx.executeWithoutResult { repo.save(row) }
        } catch (err: org.springframework.dao.DataAccessException) {
            // Status recording must never mask the job outcome; the next tick retries.
            timesupapi.platform.log.log(
                "times-up-api",
                "warn",
                "job status save failed",
                mapOf("error" to err.javaClass.simpleName),
            )
        }
    }
}

/** Nullable-recorder entry point for jobs: tests construct jobs without a recorder. */
fun JobRunRecorder?.runJob(jobId: String, respectPause: Boolean = true, block: () -> Unit) {
    if (this == null) {
        block()
    } else {
        run(jobId, respectPause, block)
    }
}
