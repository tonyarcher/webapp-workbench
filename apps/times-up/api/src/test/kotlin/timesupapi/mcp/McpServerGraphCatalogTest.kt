package timesupapi.mcp

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.springframework.ai.mcp.annotation.provider.tool.SyncModernMcpToolProvider

/** The MODERN graph bean serves exactly the nine graph tools, apart from the original fifteen. */
class McpServerGraphCatalogTest {
    private fun provider(): SyncModernMcpToolProvider {
        val graph = McpServerGraphTools(
            mock(), ObjectMapper(), mock(), mock(), mock(),
            mock(), mock(), mock(), mock(), mock(), mock(), mock(),
        )
        return SyncModernMcpToolProvider(listOf(graph))
    }

    @Test
    fun graphBeanServesExactlyNineTools() {
        val names = provider().getTools().map { it.definition().name() }.toSet()
        assertEquals(
            setOf(
                "list_clusters",
                "get_cluster",
                "story_coverage",
                "entity_dossier",
                "list_editions",
                "get_edition",
                "newspaper_sources",
                "publish_newspaper",
                "compose_newspaper",
            ),
            names,
        )
    }

    @Test
    fun graphToolsAreDistinctFromOriginalFifteen() {
        val names = provider().getTools().map { it.definition().name() }.toSet()
        val original = setOf(
            "list_feeds", "list_folders", "search_articles", "open_summary", "fetch_body",
            "quote_highlight", "list_interests", "list_promotions", "explain_promotion",
            "list_import_status", "star_article", "save_for_later", "add_to_board",
            "approve_source_candidate", "skip_source_candidate",
        )
        assertEquals(15, original.size)
        assertTrue(names.intersect(original).isEmpty())
    }
}
