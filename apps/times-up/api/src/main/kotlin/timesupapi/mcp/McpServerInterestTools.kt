package timesupapi.mcp

import com.fasterxml.jackson.databind.ObjectMapper
import io.modelcontextprotocol.modern.McpSchema.CallToolOutcome
import org.springframework.ai.mcp.annotation.McpTool
import org.springframework.ai.mcp.annotation.McpToolParam
import org.springframework.stereotype.Component

/** Spring AI MODERN transport over the same interest delegates as POST /mcp. */
@Component
class McpServerInterestTools(
    private val principals: McpPrincipalService,
    private val interests: McpInterestTools,
    private val mapper: ObjectMapper,
) {
    @McpTool(
        name = "list_interests",
        description = "Interests the reader follows, with weights, origins, and source dispositions.",
    )
    fun listInterests(): CallToolOutcome {
        val principal = principals.current()
        return serverResult(mapper, interests.interests(principal.userId))
    }

    @McpTool(name = "list_promotions", description = "Today's promoted lane with match reasons.")
    fun listPromotions(): CallToolOutcome {
        val principal = principals.current()
        return serverResult(mapper, interests.promotions(principal.userId))
    }

    @McpTool(
        name = "explain_promotion",
        description = "Why one article did or did not surface in today's promoted lane.",
    )
    fun explainPromotion(
        @McpToolParam(description = "Article id.", required = true) articleId: String,
    ): CallToolOutcome {
        val principal = principals.current()
        return serverResult(mapper, interests.explainPromotion(principal.userId, articleId))
    }

    @McpTool(name = "list_import_status", description = "Import batch progress for the signed-in reader.")
    fun listImportStatus(): CallToolOutcome {
        val principal = principals.current()
        return serverResult(mapper, interests.importStatus(principal.userId))
    }
}
