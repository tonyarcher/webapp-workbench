package timesupapi.mcp

import com.fasterxml.jackson.databind.ObjectMapper
import io.modelcontextprotocol.modern.McpSchema.CallToolOutcome
import org.springframework.ai.mcp.annotation.McpTool
import org.springframework.ai.mcp.annotation.McpToolParam
import org.springframework.stereotype.Component

/** Spring AI MODERN transport over the same article delegates as POST /mcp. */
@Component
class McpServerArticleTools(
    private val principals: McpPrincipalService,
    private val articles: McpArticleTools,
    private val mapper: ObjectMapper,
) {
    @McpTool(name = "search_articles", description = "Search articles with the reader's query operators.")
    fun searchArticles(
        @McpToolParam(description = "Query text with the reader's operators.", required = true) q: String,
    ): CallToolOutcome {
        val principal = principals.current()
        return serverResult(mapper, articles.search(principal.userId, q))
    }

    @McpTool(name = "open_summary", description = "Title, summary and excerpt for one article. No body.")
    fun openSummary(@McpToolParam(description = "Article id.", required = true) articleId: String): CallToolOutcome {
        val principal = principals.current()
        return serverResult(mapper, articles.summary(principal.userId, articleId))
    }

    @McpTool(
        name = "fetch_body",
        description = "Stored article body, loaded on demand through the reader's tiering seam.",
    )
    fun fetchBody(@McpToolParam(description = "Article id.", required = true) articleId: String): CallToolOutcome {
        val principal = principals.current()
        return serverResult(mapper, articles.body(principal.userId, articleId))
    }

    @McpTool(name = "quote_highlight", description = "Verbatim key lines with article provenance.")
    fun quoteHighlight(
        @McpToolParam(description = "Article id.", required = true) articleId: String,
    ): CallToolOutcome {
        val principal = principals.current()
        return serverResult(mapper, articles.quote(principal.userId, articleId))
    }
}
