package timesupapi.feeds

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

class AdminFeedOpsControllerTest {
    private val user: IdentityUser = mock()
    private val service: AdminFeedOpsService = mock()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(AdminFeedOpsController(user, service))
        .setControllerAdvice(ErrorAdvice())
        .build()
    private val feedId: UUID = UUID.randomUUID()

    @Test
    fun nonAdminIs404() {
        whenever(user.isAdmin).thenReturn(false)
        mvc.perform(get("/admin/feeds/ops").header("X-Api-Version", "1"))
            .andExpect(status().isNotFound)
    }

    @Test
    fun listWithoutIdsUsesSummaryStalest() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(service.summary(50)).thenReturn(FeedOpsSummaryJson(1, 0, 0, 0, emptyList()))
        mvc.perform(get("/admin/feeds/ops").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.feeds").isArray)
    }

    @Test
    fun listWithIdsDelegatesToListOps() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(service.listOps(listOf(feedId))).thenReturn(emptyList())
        mvc.perform(get("/admin/feeds/ops").queryParam("ids", " $feedId ").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
        verify(service).listOps(listOf(feedId))
    }

    @Test
    fun listWithBlankIdsUsesSummaryPath() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(service.summary(50)).thenReturn(FeedOpsSummaryJson(0, 0, 0, 0, emptyList()))
        mvc.perform(get("/admin/feeds/ops").queryParam("ids", "  ").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
    }

    @Test
    fun listWithInvalidIdIs400() {
        whenever(user.isAdmin).thenReturn(true)
        mvc.perform(get("/admin/feeds/ops").queryParam("ids", "not-a-uuid").header("X-Api-Version", "1"))
            .andExpect(status().isBadRequest)
    }

    @Test
    fun summaryDefaultsLimit() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(service.summary(50)).thenReturn(FeedOpsSummaryJson(0, 0, 0, 0, emptyList()))
        mvc.perform(get("/admin/feeds/ops/summary").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.totalFeeds").value(0))
    }

    @Test
    fun summaryWithExplicitLimitDelegates() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(service.summary(7)).thenReturn(FeedOpsSummaryJson(3, 0, 0, 0, emptyList()))
        mvc.perform(get("/admin/feeds/ops/summary").queryParam("limit", "7").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.totalFeeds").value(3))
    }

    @Test
    fun invalidFeedIdIs400() {
        whenever(user.isAdmin).thenReturn(true)
        mvc.perform(post("/admin/feeds/not-a-uuid/pause").header("X-Api-Version", "1"))
            .andExpect(status().isBadRequest)
    }

    @Test
    fun bulkPreviewDelegatesWithParsedIds() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(service.previewBulkRemove(listOf(feedId))).thenReturn(
            BulkRemovePreviewJson(1, 2, 9, "tok123"),
        )
        mvc.perform(
            post("/admin/feeds/bulk-remove/preview")
                .contentType("application/json")
                .content("""{"ids":["$feedId"]}""")
                .header("X-Api-Version", "1"),
        )
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.confirmToken").value("tok123"))
    }

    @Test
    fun bulkApplyWithoutTokenIs400() {
        whenever(user.isAdmin).thenReturn(true)
        mvc.perform(
            post("/admin/feeds/bulk-remove/apply")
                .contentType("application/json")
                .content("""{"ids":["$feedId"]}""")
                .header("X-Api-Version", "1"),
        )
            .andExpect(status().isBadRequest)
    }

    @Test
    fun bulkApplyWithoutIdsIs400() {
        whenever(user.isAdmin).thenReturn(true)
        mvc.perform(
            post("/admin/feeds/bulk-remove/apply")
                .contentType("application/json")
                .content("""{"confirmToken":"tok123"}""")
                .header("X-Api-Version", "1"),
        )
            .andExpect(status().isBadRequest)
    }

    @Test
    fun bulkApplyWithTokenDelegates() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(user.id).thenReturn(UUID.randomUUID())
        mvc.perform(
            post("/admin/feeds/bulk-remove/apply")
                .contentType("application/json")
                .content("""{"ids":["$feedId"],"confirmToken":"tok123"}""")
                .header("X-Api-Version", "1"),
        )
            .andExpect(status().isOk)
    }
}
