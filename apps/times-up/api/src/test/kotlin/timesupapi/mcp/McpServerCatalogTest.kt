package timesupapi.mcp

import com.fasterxml.jackson.databind.ObjectMapper
import io.modelcontextprotocol.modern.McpSchema
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.springframework.ai.mcp.annotation.provider.tool.SyncModernMcpToolProvider

private const val TOOL_COUNT = 15

/**
 * The MCP transport must answer tools/list with the fixed fifteen-tool
 * contract. The provider below is the framework's own adapter from
 * @McpTool beans to served tools, so these assertions cover the served
 * catalog, not copies.
 */

private val EXPECTED_TOOLS = setOf(
    "list_feeds",
    "list_folders",
    "search_articles",
    "open_summary",
    "fetch_body",
    "quote_highlight",
    "list_interests",
    "list_promotions",
    "explain_promotion",
    "list_import_status",
    "star_article",
    "save_for_later",
    "add_to_board",
    "approve_source_candidate",
    "skip_source_candidate",
)
class McpServerCatalogTest {
    private fun provider(): SyncModernMcpToolProvider {
        val mapper = ObjectMapper()
        val principals: McpPrincipalService = mock()
        val library = McpServerLibraryTools(principals, mock(), mapper)
        val articles = McpServerArticleTools(principals, mock(), mapper)
        val interests = McpServerInterestTools(principals, mock(), mapper)
        val writes = McpServerWriteTools(principals, mock(), mock(), mapper)
        return SyncModernMcpToolProvider(listOf(library, articles, interests, writes))
    }

    @Test
    fun transportServesAllFifteenTools() {
        val names = provider().getTools().map { it.definition().name() }.toSet()
        assertEquals(TOOL_COUNT, names.size)
        assertEquals(EXPECTED_TOOLS, names)
    }

    @Test
    fun toolContractsAreWellFormed() {
        val definitions = provider().getTools().associate { it.definition().name() to it.definition() }
        for ((name, definition) in definitions) {
            assertTrue(definition.description().isNotBlank(), name)
            assertEquals("object", definition.inputSchema()["type"], name)
        }
        val search = definitions["search_articles"] ?: error("missing search_articles")
        assertEquals(setOf("q"), definitionRequired(search))
        val star = definitions["star_article"] ?: error("missing star_article")
        assertEquals(setOf("articleId", "confirm"), definitionRequired(star))
    }

    private fun definitionRequired(definition: McpSchema.Tool): Set<String> {
        val required = definition.inputSchema()["required"] as? List<*>
        return required?.map { it.toString() }.orEmpty().toSet()
    }
}
