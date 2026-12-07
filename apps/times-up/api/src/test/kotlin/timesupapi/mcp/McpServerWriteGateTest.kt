package timesupapi.mcp

import com.fasterxml.jackson.databind.ObjectMapper
import io.modelcontextprotocol.modern.McpSchema.CallToolOutcome
import io.modelcontextprotocol.modern.McpSchema.CallToolResult
import io.modelcontextprotocol.modern.McpSchema.ElicitResult
import io.modelcontextprotocol.modern.McpSchema.InputRequiredResult
import io.modelcontextprotocol.modern.McpSchema.TextContent
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import org.springframework.ai.mcp.annotation.context.McpModernRequestContext
import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException
import java.util.UUID

private val GATE_UID: UUID = UUID.fromString("88888888-8888-8888-8888-888888888888")
private val GATE_SID: UUID = UUID.fromString("99999999-9999-9999-9999-999999999999")

/** Writes stay consent-gated on the Spring AI transport (issue #285). */
class McpServerWriteGateTest {
    private val principals: McpPrincipalService = mock()
    private val write: McpWriteTools = mock()
    private val interestWrite: McpInterestWriteTools = mock()
    private val tools = McpServerWriteTools(principals, write, interestWrite, ObjectMapper())
    private val allowed = McpPrincipal(GATE_UID, "desk", true)
    private val readOnly = McpPrincipal(GATE_UID, "desk", false)
    private val plain: McpModernRequestContext = mock()

    private fun accepting(): McpModernRequestContext {
        val context: McpModernRequestContext = mock()
        whenever(context.inputResponse("confirm", ElicitResult::class.java))
            .thenReturn(ElicitResult.accept(mapOf<String, Any>("confirm" to true)))
        return context
    }

    private fun declining(): McpModernRequestContext {
        val context: McpModernRequestContext = mock()
        whenever(context.inputResponse("confirm", ElicitResult::class.java))
            .thenReturn(ElicitResult.decline())
        return context
    }

    private fun calls(): List<() -> CallToolOutcome> = listOf(
        { tools.starArticle(plain, "a1", null) },
        { tools.saveForLater(plain, "a1", null) },
        { tools.addToBoard(plain, "a1", "b1", null) },
        { tools.approveSourceCandidate(plain, GATE_SID.toString(), "https://example.com/f", "F", null) },
        { tools.skipSourceCandidate(plain, GATE_SID.toString(), "dup", null) },
    )

    @Test
    fun writesWithoutConsentAreForbidden() {
        whenever(principals.current()).thenReturn(readOnly)
        for (call in calls()) {
            forbidden(call)
        }
        verifyNoInteractions(write, interestWrite)
    }

    private fun forbidden(call: () -> CallToolOutcome) {
        try {
            val outcome = call()
            throw AssertionError("write without consent executed: " + outcome)
        } catch (expected: ApiException) {
            assertEquals(HttpStatus.FORBIDDEN, expected.status)
        }
    }

    @Test
    fun writesWithoutConfirmAskForApproval() {
        whenever(principals.current()).thenReturn(allowed)
        for (call in calls()) {
            val outcome = call()
            assertTrue(outcome is InputRequiredResult)
            assertTrue((outcome as InputRequiredResult).inputRequests().containsKey("confirm"))
        }
        verifyNoInteractions(write, interestWrite)
    }

    @Test
    fun writesWithConfirmExecute() {
        whenever(principals.current()).thenReturn(allowed)
        whenever(write.star(any(), any())).thenReturn(mapOf("status" to "starred"))
        whenever(write.save(any(), any())).thenReturn(mapOf("status" to "saved"))
        whenever(write.board(any(), any(), any())).thenReturn(mapOf("status" to "pinned"))
        whenever(interestWrite.approve(any(), any(), any(), any())).thenReturn(mapOf("status" to "approved"))
        whenever(interestWrite.skip(any(), any(), any())).thenReturn(mapOf("status" to "skipped"))
        val outcomes = listOf(
            tools.starArticle(plain, "a1", "star_article"),
            tools.saveForLater(plain, "a1", "save_for_later"),
            tools.addToBoard(plain, "a1", "b1", "add_to_board"),
            tools.approveSourceCandidate(
                plain,
                GATE_SID.toString(),
                "https://example.com/f",
                "F",
                "approve_source_candidate",
            ),
            tools.skipSourceCandidate(plain, GATE_SID.toString(), "dup", "skip_source_candidate"),
        )
        val markers = listOf("starred", "saved", "pinned", "approved", "skipped")
        for (index in outcomes.indices) {
            assertTrue(textOf(outcomes[index]).contains(markers[index]))
        }
    }

    @Test
    fun acceptedElicitationExecutes() {
        whenever(principals.current()).thenReturn(allowed)
        whenever(write.star(any(), any())).thenReturn(mapOf("status" to "starred"))
        val outcome = tools.starArticle(accepting(), "a1", "typo")
        assertTrue(textOf(outcome).contains("starred"))
    }

    @Test
    fun declinedElicitationAsksAgain() {
        whenever(principals.current()).thenReturn(allowed)
        val outcome = tools.starArticle(declining(), "a1", "typo")
        assertTrue(outcome is InputRequiredResult)
        verifyNoInteractions(write, interestWrite)
    }

    @Test
    fun invalidSourceIdIsRejected() {
        whenever(principals.current()).thenReturn(allowed)
        val err = assertThrows<ApiException> {
            tools.approveSourceCandidate(plain, "nope", "https://example.com/f", "F", "approve_source_candidate")
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    private fun textOf(outcome: CallToolOutcome): String {
        assertTrue(outcome is CallToolResult)
        val content = (outcome as CallToolResult).content().single()
        return (content as TextContent).text()
    }
}
