package timesupapi.mcp

import com.fasterxml.jackson.databind.ObjectMapper
import io.modelcontextprotocol.modern.McpSchema.CallToolOutcome
import org.springframework.ai.mcp.annotation.McpTool
import org.springframework.ai.mcp.annotation.McpToolParam
import org.springframework.ai.mcp.annotation.context.McpModernRequestContext
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Component
import timesupapi.platform.ApiException
import java.util.UUID

/**
 * Spring AI MODERN transport for the consented write tools (issue #285).
 *
 * Execution is consent-gated like POST /mcp: without `mcp_writes=true`
 * the call answers 403. The confirm step differs by design: where POST /mcp
 * rejects a missing or wrong `confirm` with a -32000 error, this transport
 * answers with an elicitation request through the framework's multi
 * round-trip approval mechanism instead of executing, so a client that can
 * elicit may confirm out of band and retry. Unlike POST /mcp,
 * which filters tools/list per caller, the framework advertises every tool
 * to every authenticated caller: the SDK registers tools statically at
 * server build time, so per-request advertisement would mean forking its
 * dispatch. The consent boundary stays at execution.
 */
@Component
class McpServerWriteTools(
    private val principals: McpPrincipalService,
    private val write: McpWriteTools,
    private val interestWrite: McpInterestWriteTools,
    private val mapper: ObjectMapper,
) {
    @McpTool(
        name = "star_article",
        description = "Star an article. Requires write consent and an explicit confirm.",
    )
    fun starArticle(
        context: McpModernRequestContext,
        @McpToolParam(description = "Article id.", required = true) articleId: String,
        @McpToolParam(description = "Must equal star_article.", required = true) confirm: String?,
    ): CallToolOutcome = guarded(context, "star_article", "star article " + articleId, confirm) { uid ->
        write.star(uid, articleId)
    }

    @McpTool(
        name = "save_for_later",
        description = "Save an article for later. Requires consent and confirm.",
    )
    fun saveForLater(
        context: McpModernRequestContext,
        @McpToolParam(description = "Article id.", required = true) articleId: String,
        @McpToolParam(description = "Must equal save_for_later.", required = true) confirm: String?,
    ): CallToolOutcome = guarded(context, "save_for_later", "save article " + articleId, confirm) { uid ->
        write.save(uid, articleId)
    }

    @McpTool(
        name = "add_to_board",
        description = "Pin an article to a board. Requires consent and confirm.",
    )
    fun addToBoard(
        context: McpModernRequestContext,
        @McpToolParam(description = "Article id.", required = true) articleId: String,
        @McpToolParam(description = "Board id.", required = true) boardId: String,
        @McpToolParam(description = "Must equal add_to_board.", required = true) confirm: String?,
    ): CallToolOutcome = guarded(context, "add_to_board", "pin article " + articleId, confirm) { uid ->
        write.board(uid, articleId, boardId)
    }

    @McpTool(
        name = "approve_source_candidate",
        description = "Approve a discovered feed for a resolved source. Requires consent and confirm.",
    )
    fun approveSourceCandidate(
        context: McpModernRequestContext,
        @McpToolParam(description = "Source id.", required = true) sourceId: String,
        @McpToolParam(description = "Feed URL.", required = true) feedUrl: String,
        @McpToolParam(description = "Feed title.", required = true) title: String,
        @McpToolParam(description = "Must equal approve_source_candidate.", required = true) confirm: String?,
    ): CallToolOutcome = guarded(context, "approve_source_candidate", "approve source " + sourceId, confirm) { uid ->
        interestWrite.approve(uid, parseSourceId(sourceId), feedUrl, title)
    }

    @McpTool(
        name = "skip_source_candidate",
        description = "Skip a source candidate with a reason. Requires consent and confirm.",
    )
    fun skipSourceCandidate(
        context: McpModernRequestContext,
        @McpToolParam(description = "Source id.", required = true) sourceId: String,
        @McpToolParam(description = "Reason.", required = true) reason: String,
        @McpToolParam(description = "Must equal skip_source_candidate.", required = true) confirm: String?,
    ): CallToolOutcome = guarded(context, "skip_source_candidate", "skip source " + sourceId, confirm) { uid ->
        interestWrite.skip(uid, parseSourceId(sourceId), reason)
    }

    private fun guarded(
        context: McpModernRequestContext,
        tool: String,
        action: String,
        confirm: String?,
        execute: (UUID) -> Any,
    ): CallToolOutcome {
        val principal = principals.current()
        if (!principal.writesEnabled) throw ApiException(HttpStatus.FORBIDDEN, "write tools require client consent")
        if (!confirmationGiven(context, tool, confirm)) return confirmationRequired(tool, action)
        return serverResult(mapper, execute(principal.userId))
    }

    private fun parseSourceId(raw: String): UUID = try {
        UUID.fromString(raw.trim())
    } catch (_: IllegalArgumentException) {
        throw ApiException(HttpStatus.BAD_REQUEST, "invalid source id")
    }
}
