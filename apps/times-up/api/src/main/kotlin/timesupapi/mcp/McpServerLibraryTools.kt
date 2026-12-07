package timesupapi.mcp

import com.fasterxml.jackson.databind.ObjectMapper
import io.modelcontextprotocol.modern.McpSchema.CallToolOutcome
import org.springframework.ai.mcp.annotation.McpTool
import org.springframework.stereotype.Component

/** Spring AI MODERN transport over the same library delegates as POST /mcp. */
@Component
class McpServerLibraryTools(
    private val principals: McpPrincipalService,
    private val library: McpLibraryTools,
    private val mapper: ObjectMapper,
) {
    @McpTool(name = "list_feeds", description = "Feeds the signed-in reader subscribes to.")
    fun listFeeds(): CallToolOutcome {
        val principal = principals.current()
        return serverResult(mapper, library.feeds(principal.userId))
    }

    @McpTool(name = "list_folders", description = "Folders and saved searches in the reader's library.")
    fun listFolders(): CallToolOutcome {
        val principal = principals.current()
        return serverResult(mapper, library.folders(principal.userId))
    }
}
