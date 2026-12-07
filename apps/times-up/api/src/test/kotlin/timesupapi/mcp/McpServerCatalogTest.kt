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
 * The Spring AI MODERN transport must answer tools/list with the same
 * contract as the hand-rolled POST /mcp transport (issue #285). The
 * provider below is the framework's own adapter from @McpTool beans to
 * served tools, so these assertions cover the served catalog, not copies.
 */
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
    fun springTransportServesAllFifteenTools() {
        val names = provider().getTools().map { it.definition().name() }.toSet()
        val expected = (McpToolRegistry.read + McpToolRegistry.write).map { it.name }.toSet()
        assertEquals(TOOL_COUNT, names.size)
        assertEquals(expected, names)
    }

    @Test
    fun toolContractsMatchHandRolledTransport() {
        val definitions = provider().getTools().associate { it.definition().name() to it.definition() }
        for (tool in McpToolRegistry.read + McpToolRegistry.write) {
            val definition = definitions[tool.name] ?: error("missing " + tool.name)
            assertEquals(tool.description, definition.description(), tool.name)
            assertEquals(registryRequired(tool), definitionRequired(definition), tool.name)
            assertEquals("object", definition.inputSchema()["type"], tool.name)
        }
        assertTrue(definitions.isNotEmpty())
    }

    private fun registryRequired(tool: McpTool): Set<String> =
        (tool.inputSchema["required"] as List<*>).map { it.toString() }.toSet()

    private fun definitionRequired(definition: McpSchema.Tool): Set<String> {
        val required = definition.inputSchema()["required"] as? List<*>
        return required?.map { it.toString() }.orEmpty().toSet()
    }
}
