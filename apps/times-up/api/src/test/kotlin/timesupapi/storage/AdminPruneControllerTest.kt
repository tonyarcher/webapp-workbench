package timesupapi.storage

import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import timesupapi.platform.ErrorAdvice
import timesupapi.platform.IdentityUser
import java.util.UUID
import kotlin.test.Test

class AdminPruneControllerTest {
    private val user: IdentityUser = mock()
    private val prunes: AdminPruneService = mock()
    private val housekeeping: AdminPruneHousekeepingService = mock()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(
        AdminPruneController(user, prunes),
        AdminPruneHousekeepingController(user, housekeeping),
    )
        .setControllerAdvice(ErrorAdvice())
        .build()

    @Test
    fun nonAdminPreviewIs404() {
        whenever(user.isAdmin).thenReturn(false)
        mvc.perform(
            post("/admin/storage/prune/bodies/preview").header("X-Api-Version", "1"),
        ).andExpect(status().isNotFound)
    }

    @Test
    fun adminApplyDelegates() {
        val userId = UUID.randomUUID()
        whenever(user.isAdmin).thenReturn(true)
        whenever(user.id).thenReturn(userId)
        whenever(housekeeping.applyUsage(userId)).thenReturn(PruneApplyJson("usage", 9))
        mvc.perform(
            post("/admin/storage/prune/usage/apply").header("X-Api-Version", "1"),
        ).andExpect(status().isOk)
            .andExpect(jsonPath("$.action").value("usage"))
            .andExpect(jsonPath("$.applied").value(9))
    }
}
