package timesupapi.policy
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import timesupapi.jobs.runJob
import timesupapi.platform.log.log
import java.time.Clock
import java.time.Duration

private const val DEFAULT_AUDIT_RETENTION_DAYS = 180L

/**
 * Bounds connector-audit growth: rows older than the retention window
 * are deleted daily. Audit rows are counts/actions only (≤200 chars), so
 * retention trades history depth for storage, per the minimization pass.
 */
@Component
class AuditPruner(
    private val repo: ConnectorAuditRepo,
    private val recorder: timesupapi.jobs.JobRunRecorder? = null,
    private val overrides: timesupapi.flags.OperatorSettingStore? = null,
) {
    internal var clock: Clock = Clock.systemUTC()
    internal var retentionDays: Long =
        (System.getenv("TIMES_UP_AUDIT_RETENTION_DAYS")?.toLongOrNull() ?: DEFAULT_AUDIT_RETENTION_DAYS)
            .coerceAtLeast(1)

    @Scheduled(fixedDelayString = "\${AUDIT_PRUNE_MS:86400000}")
    fun scheduledPrune() {
        recorder.runJob("audit-prune") { prune() }
    }

    /** Delete audit rows older than the retention window. Returns rows removed. */
    fun prune(): Int {
        val days = overrides?.override("audit.retentionDays")?.toLongOrNull()?.coerceAtLeast(1)
            ?: retentionDays
        val cutoff = clock.instant().minus(Duration.ofDays(days))
        val removed = repo.deleteOlderThan(cutoff)
        if (removed > 0) log("times-up-api", "info", "audit prune", mapOf("removed" to removed))
        return removed
    }
}
