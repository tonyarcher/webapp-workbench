package timesupapi.storage

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.platform.ApiException
import timesupapi.policy.AuditService
import java.time.Clock
import java.util.UUID

private const val DRILL_PREFIX = "drill"
private const val DRILL_ROUNDTRIP_BYTES = 64 * 1024

/**
 * Q6 backup panel service: operator-attested backup observations (the
 * pressure gate prefers the latest observation over the env value) and
 * the scratch object-store restore drill. Every mutation is audited with
 * before/after values; nothing destructive runs from here.
 */
@Service
class BackupService(
    private val observations: BackupObservationRepo,
    private val drills: DrillRunRepo,
    private val objectClient: BodyObjectClient,
    private val audit: AuditService,
) {
    internal var clock: Clock = Clock.systemUTC()

    /** Latest attested backup duration, or null when none recorded yet. */
    fun latestDurationMinutes(): Int? = observations.findFirstByOrderByRecordedAtDesc().orElse(null)?.durationMinutes

    fun recordObservation(userId: UUID, durationMinutes: Int, ageMinutes: Int): BackupObservationEntity {
        if (durationMinutes < 0 || ageMinutes < 0) {
            throw ApiException(HttpStatus.BAD_REQUEST, "backup minutes must be non-negative")
        }
        val previous = observations.findFirstByOrderByRecordedAtDesc().orElse(null)
        val saved = observations.save(
            BackupObservationEntity(
                recordedAt = clock.instant(),
                durationMinutes = durationMinutes,
                ageMinutes = ageMinutes,
                recordedBy = userId,
            ),
        )
        audit.record(
            userId,
            "admin.backup.observe",
            "durationMinutes=${previous?.durationMinutes ?: "none"}->$durationMinutes " +
                "ageMinutes=${previous?.ageMinutes ?: "none"}->$ageMinutes",
        )
        return saved
    }

    /**
     * Scratch restore drill: write a throwaway object under a drill key,
     * read it back, compare, delete. Exercises the real object store
     * without touching article data. Result is persisted either way.
     */
    fun runDrill(userId: UUID): DrillRunEntity {
        val key = "$DRILL_PREFIX/${UUID.randomUUID()}.bin"
        val payload = ByteArray(DRILL_ROUNDTRIP_BYTES) { (it % 251).toByte() }
        val failure = roundTrip(key, payload)
        val run = drills.save(
            DrillRunEntity(
                ranAt = clock.instant(),
                result = if (failure == null) "success" else "failure",
                detail = failure?.take(MAX_DETAIL_CHARS) ?: "scratch object round-trip ok",
                ranBy = userId,
            ),
        )
        audit.record(userId, "admin.backup.drill", "result=${run.result}")
        return run
    }

    private fun roundTrip(key: String, payload: ByteArray): String? {
        val outcome = runCatching {
            objectClient.put(key, payload)
            val back = objectClient.get(key)
            if (back != null && back.contentEquals(payload)) null else "object round-trip mismatch"
        }
        try {
            objectClient.delete(key)
        } catch (_: Exception) {
            // Best-effort scratch cleanup; a leaked drill object is one small key.
        }
        return outcome.fold(
            onSuccess = { it },
            onFailure = { err ->
                if (err is Error) throw err
                "${err.javaClass.simpleName}: ${err.message.orEmpty()}"
            },
        )
    }

    companion object {
        private const val MAX_DETAIL_CHARS = 200
    }
}
