package timesupapi.mcp

import com.fasterxml.jackson.databind.ObjectMapper
import io.modelcontextprotocol.modern.McpSchema.CallToolOutcome
import io.modelcontextprotocol.modern.McpSchema.CallToolResult
import io.modelcontextprotocol.modern.McpSchema.ElicitFormRequest
import io.modelcontextprotocol.modern.McpSchema.ElicitResult
import io.modelcontextprotocol.modern.McpSchema.InputRequiredResult
import io.modelcontextprotocol.modern.McpSchema.TextContent
import org.springframework.ai.mcp.annotation.context.McpModernRequestContext

private const val CONFIRM_KEY = "confirm"

/**
 * Shared result builders for the MCP transport.
 *
 * Read tools return metadata maps serialized to one JSON text part.
 * Write tools keep the confirm gate: an
 * explicit `confirm` argument equal to the tool name executes at once, and a
 * missing or wrong one answers with an elicitation request through the
 * framework's multi round-trip approval mechanism instead of executing.
 * (The retired hand-rolled POST /mcp transport differed only in how a
 * missing confirm was answered with an error.)
 */
internal fun serverResult(mapper: ObjectMapper, value: Any): CallToolOutcome {
    val text = TextContent.builder(mapper.writeValueAsString(value)).build()
    return CallToolResult.builder().addContent(text).build()
}

internal fun confirmationRequired(tool: String, action: String): CallToolOutcome {
    val schema = mapOf(
        "type" to "object",
        "properties" to mapOf(CONFIRM_KEY to mapOf("type" to "boolean")),
    )
    val request = ElicitFormRequest.builder("Confirm " + action + "?", schema).build()
    return InputRequiredResult.builder().elicit(CONFIRM_KEY, request).requestState(tool).build()
}

internal fun confirmationGiven(context: McpModernRequestContext, tool: String, confirm: String?): Boolean {
    if (confirm == tool) return true
    val answer: ElicitResult? = context.inputResponse(CONFIRM_KEY, ElicitResult::class.java)
    return answer?.action() == ElicitResult.Action.ACCEPT && answer.content()[CONFIRM_KEY] == true
}
