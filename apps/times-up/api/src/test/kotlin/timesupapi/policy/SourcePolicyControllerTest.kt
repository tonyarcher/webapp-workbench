package timesupapi.policy

import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import timesupapi.platform.ErrorAdvice
import timesupapi.platform.IdentityUser
import java.util.UUID
import kotlin.test.Test

class SourcePolicyControllerTest {
    private val user: IdentityUser = mock()
    private val policies: SourcePolicyService = mock()
    private val audit: AuditService = mock()
    private val userId: UUID = UUID.randomUUID()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(SourcePolicyController(user, policies, audit))
        .setControllerAdvice(ErrorAdvice())
        .build()

    @Test
    fun auditDefaultsToFiftyAndHonorsLimit() {
        whenever(user.id).thenReturn(userId)
        whenever(audit.list(userId, 50)).thenReturn(emptyList())
        whenever(audit.list(userId, 5)).thenReturn(emptyList())
        mvc.perform(get("/audit").header("X-Api-Version", "1")).andExpect(status().isOk)
        mvc.perform(get("/audit?limit=5").header("X-Api-Version", "1")).andExpect(status().isOk)
        verify(audit).list(userId, 50)
        verify(audit).list(userId, 5)
    }

    @Test
    fun updateAuditsAndReturnsPolicy() {
        whenever(user.id).thenReturn(userId)
        whenever(policies.update(eq(userId), any(), any(), any()))
            .thenReturn(SourcePolicyJson(listOf("a.example"), emptyList(), listOf("reddit")))
        mvc.perform(
            put("/source-policies")
                .header("X-Api-Version", "1")
                .contentType("application/json")
                .content("""{"deniedHosts":["a.example"],"allowedHosts":[],"pausedKinds":["reddit"]}"""),
        ).andExpect(status().isOk)
            .andExpect(jsonPath("$.deniedHosts[0]").value("a.example"))
        verify(audit).record(userId, "policy.update", "paused=1 denied=1 allowed=0")
    }
}
