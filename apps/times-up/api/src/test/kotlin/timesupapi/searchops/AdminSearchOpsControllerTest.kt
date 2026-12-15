package timesupapi.searchops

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

class AdminSearchOpsControllerTest {
    private val user: IdentityUser = mock()
    private val service: AdminSearchOpsService = mock()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(AdminSearchOpsController(user, service))
        .setControllerAdvice(ErrorAdvice())
        .build()
    private val userId: UUID = UUID.randomUUID()

    @Test
    fun nonAdminIs404() {
        whenever(user.isAdmin).thenReturn(false)
        mvc.perform(get("/admin/search/ops").header("X-Api-Version", "1"))
            .andExpect(status().isNotFound)
    }

    @Test
    fun opsDelegatesForAdmin() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(user.id).thenReturn(userId)
        whenever(service.ops()).thenReturn(
            AdminSearchOpsJson(
                500L, 600L, 100L, 200L, 300L, 400L, 42L,
                SearchUsageJson(30, 10L, 1L, 8L, 2L, listOf(LatencyBucketJson("<50ms", 10L)), "<50ms"),
                listOf(TriggerReadingJson("Stage 1 search latency", "<50ms", "p95 under 200ms", false)),
            ),
        )
        mvc.perform(get("/admin/search/ops").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.searchTrgmIndexBytes").value(400))
            .andExpect(jsonPath("$.triggers[0].tripped").value(false))
        verify(service).ops()
    }
}
