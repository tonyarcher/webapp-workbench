package timesupapi.jobs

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

class AdminJobsControllerTest {
    private val user: IdentityUser = mock()
    private val service: AdminJobsService = mock()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(AdminJobsController(user, service))
        .setControllerAdvice(ErrorAdvice())
        .build()

    @Test
    fun nonAdminIs404() {
        whenever(user.isAdmin).thenReturn(false)
        mvc.perform(get("/admin/jobs").header("X-Api-Version", "1"))
            .andExpect(status().isNotFound)
    }

    @Test
    fun adminListsJobsWithNeverRunState() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(service.list()).thenReturn(
            listOf(
                JobStatusJson(
                    "feed-poller", "Feed poller", "every minute", "never-run", null, null, null, 0, false, false,
                ),
            ),
        )
        mvc.perform(get("/admin/jobs").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.jobs[0].jobId").value("feed-poller"))
            .andExpect(jsonPath("$.jobs[0].state").value("never-run"))
    }

    @Test
    fun pauseDelegatesAndAudits() {
        val userId = UUID.randomUUID()
        whenever(user.isAdmin).thenReturn(true)
        whenever(user.id).thenReturn(userId)
        mvc.perform(post("/admin/jobs/feed-poller/pause").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
        verify(service).setPaused(userId, "feed-poller", true)
    }
}
