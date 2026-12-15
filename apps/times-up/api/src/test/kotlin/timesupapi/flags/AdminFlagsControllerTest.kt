package timesupapi.flags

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
import java.util.UUID
import kotlin.test.Test

class AdminFlagsControllerTest {
    private val user: IdentityUser = mock()
    private val service: AdminFlagsService = mock()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(AdminFlagsController(user, service))
        .setControllerAdvice(ErrorAdvice())
        .build()
    private val userId: UUID = UUID.randomUUID()

    @Test
    fun nonAdminIs404OnAllRoutes() {
        whenever(user.isAdmin).thenReturn(false)
        mvc.perform(get("/admin/flags").header("X-Api-Version", "1"))
            .andExpect(status().isNotFound)
        mvc.perform(
            post("/admin/flags/interests.importEnabled/preview")
                .contentType("application/json")
                .content("""{"value":"false"}""")
                .header("X-Api-Version", "1"),
        ).andExpect(status().isNotFound)
    }

    @Test
    fun previewDelegatesForAdmin() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(service.preview("audit.retentionDays", "30"))
            .thenReturn(SettingPreviewJson("audit.retentionDays", "30", "effect", 12L, "tok"))
        mvc.perform(
            post("/admin/flags/audit.retentionDays/preview")
                .contentType("application/json")
                .content("""{"value":"30"}""")
                .header("X-Api-Version", "1"),
        )
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.dryRunCount").value(12))
            .andExpect(jsonPath("$.confirmToken").value("tok"))
        verify(service).preview("audit.retentionDays", "30")
    }
}
