package timesupapi.interests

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

class AdminInterestOpsControllerTest {
    private val user: IdentityUser = mock()
    private val service: AdminInterestOpsService = mock()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(AdminInterestOpsController(user, service))
        .setControllerAdvice(ErrorAdvice())
        .build()
    private val batchId: UUID = UUID.randomUUID()
    private val userId: UUID = UUID.randomUUID()

    @Test
    fun nonAdminIs404() {
        whenever(user.isAdmin).thenReturn(false)
        mvc.perform(get("/admin/interests/ops").header("X-Api-Version", "1"))
            .andExpect(status().isNotFound)
    }

    @Test
    fun opsDelegatesForAdmin() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(user.id).thenReturn(userId)
        whenever(service.ops(userId)).thenReturn(
            AdminInterestOpsJson(
                emptyList(),
                ResolverOpsJson(true, false, false, 0, 0, 0, 0, 0, null, null, null, 0, 10, 200L, 600),
                PromotionOpsJson(true, null, null, 0, emptyMap(), null, null, null),
                InterestBudgetsJson(true, true, true, true, true, 20, 500, 0),
            ),
        )
        mvc.perform(get("/admin/interests/ops").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.resolver.batchSize").value(10))
    }

    @Test
    fun invalidBatchIdIs400() {
        whenever(user.isAdmin).thenReturn(true)
        mvc.perform(post("/admin/interests/import/not-a-uuid/pause").header("X-Api-Version", "1"))
            .andExpect(status().isBadRequest)
    }

    @Test
    fun cancelWithoutTokenIs400() {
        whenever(user.isAdmin).thenReturn(true)
        mvc.perform(
            post("/admin/interests/import/$batchId/cancel")
                .contentType("application/json")
                .content("{}")
                .header("X-Api-Version", "1"),
        )
            .andExpect(status().isBadRequest)
    }

    @Test
    fun rebuildDelegatesForAdmin() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(user.id).thenReturn(userId)
        whenever(service.rebuildPromotion(userId)).thenReturn(
            PromotionOpsJson(true, 5L, 12L, 2, mapOf("matched interest" to 2), 9L, true, null),
        )
        mvc.perform(post("/admin/interests/promotion/rebuild").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.rowCount").value(2))
        verify(service).rebuildPromotion(userId)
    }
}
