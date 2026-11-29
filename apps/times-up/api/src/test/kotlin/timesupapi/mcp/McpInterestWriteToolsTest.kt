package timesupapi.mcp

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.interests.ApprovalService
import timesupapi.interests.InterestFlags
import timesupapi.interests.InterestFlagsService
import timesupapi.interests.SourceApprovalResult
import timesupapi.interests.SourceEntity
import timesupapi.interests.SourceService
import timesupapi.platform.ApiException
import java.util.UUID
import kotlin.test.assertEquals

class McpInterestWriteToolsTest {
    private val sources: SourceService = mock()
    private val approval: ApprovalService = mock()
    private val flags: InterestFlagsService = mock()
    private val tools = McpInterestWriteTools(sources, approval, flags)
    private val userId = UUID.randomUUID()
    private val sourceId = UUID.randomUUID()

    @Test
    fun approveDelegatesToTheSourceApprovalPath() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(approval.approve(eq(userId), eq(sourceId), any(), any(), eq("approve"))).thenReturn(
            SourceApprovalResult("feed-1", true, "approval-1", 123L),
        )

        val result = tools.approve(userId, sourceId, "https://reuters.com/feed", "Reuters") as Map<*, *>

        assertEquals("approved", result["status"])
        assertEquals("feed-1", result["feedId"])
        verify(approval).approve(userId, sourceId, "https://reuters.com/feed", "Reuters", "approve")
    }

    @Test
    fun skipRequiresAnOwnedSourceAndReason() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(
            sources.get(userId, sourceId),
        ).thenReturn(SourceEntity(id = sourceId, userId = userId, label = "Reuters", key = "reuters"))

        val result = tools.skip(userId, sourceId, " not relevant ") as Map<*, *>

        assertEquals("skipped", result["status"])
        verify(sources).skip(userId, sourceId, " not relevant ")
        val blank = assertThrows<ApiException> { tools.skip(userId, sourceId, " ") }
        assertEquals(HttpStatus.BAD_REQUEST, blank.status)
        val missing = assertThrows<ApiException> { tools.skip(userId, UUID.randomUUID(), "no") }
        assertEquals(HttpStatus.NOT_FOUND, missing.status)
    }

    @Test
    fun resolutionFlagOffRejectsCandidateWrites() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, false, true, true))

        val approve =
            assertThrows<ApiException> { tools.approve(userId, sourceId, "https://reuters.com/feed", "Reuters") }
        val skip = assertThrows<ApiException> { tools.skip(userId, sourceId, "no") }

        assertEquals(HttpStatus.NOT_FOUND, approve.status)
        assertEquals(HttpStatus.NOT_FOUND, skip.status)
    }
}
