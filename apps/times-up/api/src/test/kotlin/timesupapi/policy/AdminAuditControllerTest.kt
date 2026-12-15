package timesupapi.policy

import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import timesupapi.platform.ErrorAdvice
import timesupapi.platform.IdentityUser
import java.util.UUID
import kotlin.test.Test

class AdminAuditControllerTest {
    private val user: IdentityUser = mock()
    private val service: AdminAuditService = mock()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(AdminAuditController(user, service))
        .setControllerAdvice(ErrorAdvice())
        .build()
    private val userId: UUID = UUID.randomUUID()

    @Test
    fun nonAdminIs404OnAllRoutes() {
        whenever(user.isAdmin).thenReturn(false)
        mvc.perform(get("/admin/audit/timeline").header("X-Api-Version", "1"))
            .andExpect(status().isNotFound)
        mvc.perform(get("/admin/access").header("X-Api-Version", "1"))
            .andExpect(status().isNotFound)
    }

    @Test
    fun timelineDelegatesForAdmin() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(user.id).thenReturn(userId)
        whenever(service.timeline(userId, null, "admin.", null, "night"))
            .thenReturn(AuditTimelineJson(emptyList(), 180L))
        mvc.perform(
            get("/admin/audit/timeline")
                .queryParam("actionPrefix", "admin.")
                .queryParam("dayPart", "night")
                .header("X-Api-Version", "1"),
        )
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.retentionDays").value(180))
        verify(service).timeline(userId, null, "admin.", null, "night")
    }
}
