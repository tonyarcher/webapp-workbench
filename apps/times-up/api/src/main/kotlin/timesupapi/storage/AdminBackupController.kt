package timesupapi.storage

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.platform.requireAdmin
import timesupapi.policy.AuditService

data class BackupObservationJson(
    val recordedAt: Long,
    val durationMinutes: Int,
    val ageMinutes: Int,
    val recordedBy: String,
)

data class DrillRunJson(val ranAt: Long, val result: String, val detail: String?, val ranBy: String)

data class AdminBackupJson(
    val latestObservation: BackupObservationJson?,
    val recentObservations: List<BackupObservationJson>,
    val lastDrill: DrillRunJson?,
    val envBackupMinutes: Long,
)

data class RecordObservationBody(val durationMinutes: Int? = null, val ageMinutes: Int? = null)

data class ChecklistBody(val step: String? = null, val done: Boolean? = null)

private val CHECKLIST_STEPS = setOf(
    "drain",
    "reindex",
    "vacuum-bodies",
    "vacuum-articles",
    "verify-counts",
    "verify-objects",
    "verify-search",
)

/** Q6 backup panel: attested inputs, drill status/run, checklist attestation. */
@RestController
class AdminBackupController(
    private val user: IdentityUser,
    private val service: BackupService,
    private val observations: BackupObservationRepo,
    private val drills: DrillRunRepo,
    private val config: BodyObjectStoreConfig,
    private val audit: AuditService,
) {
    @GetMapping("/admin/backup", headers = ["X-Api-Version=1"])
    fun status(): AdminBackupJson {
        requireAdmin(user.isAdmin)
        val recent = observations.findTop10ByOrderByRecordedAtDesc()
        return AdminBackupJson(
            latestObservation = recent.firstOrNull()?.toJson(),
            recentObservations = recent.map { it.toJson() },
            lastDrill = drills.findFirstByOrderByRanAtDesc().orElse(null)?.toJson(),
            envBackupMinutes = config.backupMinutes,
        )
    }

    @PostMapping("/admin/backup/observations", headers = ["X-Api-Version=1"])
    fun recordObservation(@RequestBody body: RecordObservationBody): BackupObservationJson {
        requireAdmin(user.isAdmin)
        val duration = body.durationMinutes
            ?: throw ApiException(HttpStatus.BAD_REQUEST, "durationMinutes is required")
        val age = body.ageMinutes
            ?: throw ApiException(HttpStatus.BAD_REQUEST, "ageMinutes is required")
        return service.recordObservation(user.id, duration, age).toJson()
    }

    @PostMapping("/admin/backup/drill/run", headers = ["X-Api-Version=1"])
    fun runDrill(): DrillRunJson {
        requireAdmin(user.isAdmin)
        return service.runDrill(user.id).toJson()
    }

    /** Checklist completion is attestation only: an audit line, never execution. */
    @PostMapping("/admin/backup/checklist", headers = ["X-Api-Version=1"])
    fun checklist(@RequestBody body: ChecklistBody) {
        requireAdmin(user.isAdmin)
        val step = checklistStep(body)
        val done = body.done ?: throw ApiException(HttpStatus.BAD_REQUEST, "done is required")
        audit.record(user.id, "admin.backup.checklist", "step=$step done=$done")
    }

    private fun BackupObservationEntity.toJson() = BackupObservationJson(
        recordedAt = recordedAt.toEpochMilli(),
        durationMinutes = durationMinutes,
        ageMinutes = ageMinutes,
        recordedBy = recordedBy.toString(),
    )

    private fun DrillRunEntity.toJson() = DrillRunJson(
        ranAt = ranAt.toEpochMilli(),
        result = result,
        detail = detail,
        ranBy = ranBy.toString(),
    )
}

private fun checklistStep(body: ChecklistBody): String {
    val step = body.step ?: throw ApiException(HttpStatus.BAD_REQUEST, "step is required")
    if (step !in CHECKLIST_STEPS) throw ApiException(HttpStatus.BAD_REQUEST, "unknown checklist step")
    return step
}
