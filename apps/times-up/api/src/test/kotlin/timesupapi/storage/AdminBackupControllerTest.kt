package timesupapi.storage

import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import timesupapi.platform.ErrorAdvice
import timesupapi.platform.IdentityUser
import timesupapi.policy.AuditService
import java.time.Instant
import java.util.Optional
import java.util.UUID
import kotlin.test.Test

class AdminBackupControllerTest {
    private val user: IdentityUser = mock()
    private val service: BackupService = mock()
    private val observations: BackupObservationRepo = mock()
    private val drills: DrillRunRepo = mock()
    private val audit: AuditService = mock()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(
        AdminBackupController(user, service, observations, drills, BodyObjectStoreConfig(backupMinutes = 7), audit),
    ).setControllerAdvice(ErrorAdvice()).build()
    private val userId = UUID.randomUUID()

    @Test
    fun nonAdminIs404() {
        whenever(user.isAdmin).thenReturn(false)
        mvc.perform(get("/admin/backup").header("X-Api-Version", "1"))
            .andExpect(status().isNotFound)
    }

    @Test
    fun statusProjectsLatestAndHistory() {
        whenever(user.isAdmin).thenReturn(true)
        val latest = BackupObservationEntity(
            recordedAt = Instant.parse("2026-12-10T00:00:00Z"),
            durationMinutes = 12,
            ageMinutes = 45,
            recordedBy = userId,
        )
        whenever(observations.findTop10ByOrderByRecordedAtDesc()).thenReturn(listOf(latest))
        whenever(drills.findFirstByOrderByRanAtDesc()).thenReturn(Optional.empty())
        mvc.perform(get("/admin/backup").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.latestObservation.durationMinutes").value(12))
            .andExpect(jsonPath("$.envBackupMinutes").value(7))
            .andExpect(jsonPath("$.lastDrill").doesNotExist())
    }

    @Test
    fun recordWithoutDurationIs400() {
        whenever(user.isAdmin).thenReturn(true)
        mvc.perform(
            post("/admin/backup/observations")
                .contentType("application/json")
                .content("""{"ageMinutes":5}""")
                .header("X-Api-Version", "1"),
        ).andExpect(status().isBadRequest)
    }

    @Test
    fun recordDelegatesToService() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(user.id).thenReturn(userId)
        whenever(service.recordObservation(userId, 12, 45)).thenReturn(
            BackupObservationEntity(durationMinutes = 12, ageMinutes = 45, recordedBy = userId),
        )
        mvc.perform(
            post("/admin/backup/observations")
                .contentType("application/json")
                .content("""{"durationMinutes":12,"ageMinutes":45}""")
                .header("X-Api-Version", "1"),
        )
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.durationMinutes").value(12))
        verify(service).recordObservation(userId, 12, 45)
    }

    @Test
    fun checklistUnknownStepIs400() {
        whenever(user.isAdmin).thenReturn(true)
        mvc.perform(
            post("/admin/backup/checklist")
                .contentType("application/json")
                .content("""{"step":"launch","done":true}""")
                .header("X-Api-Version", "1"),
        )
            .andExpect(status().isBadRequest)
    }

    @Test
    fun checklistAttestsViaAuditOnly() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(user.id).thenReturn(userId)
        mvc.perform(
            post("/admin/backup/checklist")
                .contentType("application/json")
                .content("""{"step":"reindex","done":true}""")
                .header("X-Api-Version", "1"),
        )
            .andExpect(status().isOk)
        verify(audit).record(userId, "admin.backup.checklist", "step=reindex done=true")
    }

    @Test
    fun drillRunDelegates() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(user.id).thenReturn(userId)
        whenever(service.runDrill(userId)).thenReturn(
            DrillRunEntity(result = "success", detail = "ok", ranBy = userId),
        )
        mvc.perform(post("/admin/backup/drill/run").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.result").value("success"))
    }
}
