package timesupapi.jobs

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.interests.InterestDecayJob
import timesupapi.interests.ResolutionJob
import timesupapi.interests.TopicSensorJob
import timesupapi.platform.ApiException
import timesupapi.policy.AuditPruner
import timesupapi.policy.AuditService
import timesupapi.storage.BodyOffloadService
import timesupapi.storage.BodyPurgeService
import timesupapi.storage.ExcerptOffloadService
import timesupapi.usage.UsagePruner
import java.util.UUID

data class JobStatusJson(
    val jobId: String,
    val label: String,
    val schedule: String,
    val state: String,
    val lastFinishedAt: Long?,
    val lastDurationMs: Long?,
    val lastError: String?,
    val consecutiveFailures: Int,
    val paused: Boolean,
    val runNowAvailable: Boolean,
)

private data class JobSpec(val id: String, val label: String, val schedule: String, val runNow: Boolean)

private val CATALOG = listOf(
    JobSpec("feed-poller", "Feed poller", "every minute", false),
    JobSpec("article-topic-extractor", "Article topic extraction", "every minute", false),
    JobSpec("article-evidence-extractor", "Article evidence extraction", "every minute", false),
    JobSpec("topic-cluster-rebuild", "Topic cluster rebuild", "every 15 minutes", false),
    JobSpec("body-offload", "Body offload", "every minute", true),
    JobSpec("excerpt-offload", "Excerpt offload", "every minute", true),
    JobSpec("body-purge", "Cold body/excerpt purge", "hourly", true),
    JobSpec("usage-prune", "Usage counter prune", "daily", true),
    JobSpec("audit-prune", "Audit log prune", "daily", true),
    JobSpec("topic-sensors", "Topic sensors", "hourly", true),
    JobSpec("interest-decay", "Interest weight decay", "daily", true),
    JobSpec("resolution", "Source resolution", "every minute", true),
    JobSpec("interest-import", "Interest import chunks", "every minute", false),
    JobSpec("weekly-picks", "Weekly picks", "hourly", false),
    JobSpec("push-dispatch", "Alert push dispatch", "every 5 minutes", false),
    JobSpec("briefings", "Briefing dispatch", "every minute", false),
    JobSpec("websub", "WebSub hub subscriptions", "every 5 minutes", false),
    JobSpec("webhook-retry", "Webhook retries", "every minute", false),
)

/**
 * Q4 admin jobs surface: persisted status projection plus audited
 * pause/resume and bounded run-now actions for jobs with safe seams.
 * Run-now bypasses pause (explicit operator action) and never starts a
 * second concurrent run of single-flight jobs (their own guards hold).
 */
@Service
class AdminJobsService(
    private val repo: JobStatusRepo,
    private val recorder: JobRunRecorder,
    private val audit: AuditService,
    private val sensors: TopicSensorJob,
    private val decay: InterestDecayJob,
    private val auditPruner: AuditPruner,
    private val usagePruner: UsagePruner,
    private val purge: BodyPurgeService,
    private val bodyOffload: BodyOffloadService,
    private val excerptOffload: ExcerptOffloadService,
    private val resolution: ResolutionJob,
) {
    fun list(): List<JobStatusJson> = CATALOG.map { spec ->
        val row = repo.findById(spec.id).orElse(null)
        JobStatusJson(
            jobId = spec.id,
            label = spec.label,
            schedule = spec.schedule,
            state = stateOf(row),
            lastFinishedAt = row?.lastFinishedAt?.toEpochMilli(),
            lastDurationMs = row?.lastDurationMs,
            lastError = row?.lastError,
            consecutiveFailures = row?.consecutiveFailures ?: 0,
            paused = row?.paused == true,
            runNowAvailable = spec.runNow,
        )
    }

    fun setPaused(userId: UUID, jobId: String, paused: Boolean) {
        specOf(jobId)
        recorder.setPaused(jobId, paused)
        audit.record(userId, if (paused) "admin.jobs.pause" else "admin.jobs.resume", "job=$jobId")
    }

    fun runNow(userId: UUID, jobId: String): Int {
        val spec = specOf(jobId)
        if (!spec.runNow) throw ApiException(HttpStatus.NOT_FOUND, "job has no run-now action")
        var affected = 0
        recorder.run(jobId, respectPause = false) { affected = dispatchRun(jobId) }
        audit.record(userId, "admin.jobs.runNow", "job=$jobId count=$affected")
        return affected
    }

    private fun dispatchRun(jobId: String): Int = when (jobId) {
        "topic-sensors" -> sensors.tick()
        "interest-decay" -> decay.tick()
        "audit-prune" -> auditPruner.prune()
        "usage-prune" -> usagePruner.prune()
        "body-purge" -> purge.purgeOld()
        "body-offload" -> bodyOffload.runBatch()
        "excerpt-offload" -> excerptOffload.runBatchNow()
        "resolution" -> resolution.tick()
        else -> throw ApiException(HttpStatus.NOT_FOUND, "job has no run-now action")
    }

    private fun stateOf(row: JobStatusEntity?): String = when {
        row == null -> "never-run"
        row.paused -> "paused"
        row.lastResult == "failure" -> "failing"
        else -> "ok"
    }

    private fun specOf(jobId: String): JobSpec = CATALOG.firstOrNull { it.id == jobId }
        ?: throw ApiException(HttpStatus.NOT_FOUND, "unknown job")
}
