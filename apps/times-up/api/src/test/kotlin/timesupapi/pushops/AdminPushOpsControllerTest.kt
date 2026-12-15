package timesupapi.pushops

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

class AdminPushOpsControllerTest {
    private val user: IdentityUser = mock()
    private val service: AdminPushOpsService = mock()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(AdminPushOpsController(user, service))
        .setControllerAdvice(ErrorAdvice())
        .build()
    private val userId: UUID = UUID.randomUUID()

    @Test
    fun nonAdminIs404OnBothRoutes() {
        whenever(user.isAdmin).thenReturn(false)
        mvc.perform(get("/admin/push/ops").header("X-Api-Version", "1"))
            .andExpect(status().isNotFound)
        mvc.perform(post("/admin/push/test-send").header("X-Api-Version", "1"))
            .andExpect(status().isNotFound)
    }

    @Test
    fun testSendDelegatesForAdmin() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(user.id).thenReturn(userId)
        whenever(service.testSend(userId)).thenReturn(PushTestSendJson(1, 1, 0, 0))
        mvc.perform(post("/admin/push/test-send").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.sent").value(1))
        verify(service).testSend(userId)
    }
}
