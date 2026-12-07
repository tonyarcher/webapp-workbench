package timesupapi.mcp

import com.fasterxml.jackson.databind.ObjectMapper
import io.modelcontextprotocol.modern.McpSchema.CallToolOutcome
import io.modelcontextprotocol.modern.McpSchema.CallToolResult
import io.modelcontextprotocol.modern.McpSchema.TextContent
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import java.util.UUID

private val LIB_UID: UUID = UUID.fromString("66666666-6666-6666-6666-666666666666")

/** Library and interest reads delegate with the caller's identity. */
class McpServerLibraryInterestReadTest {
    private val principals: McpPrincipalService = mock()
    private val library: McpLibraryTools = mock()
    private val interests: McpInterestTools = mock()
    private val lib = McpServerLibraryTools(principals, library, ObjectMapper())
    private val apps = McpServerInterestTools(principals, interests, ObjectMapper())

    private fun authenticated() {
        whenever(principals.current()).thenReturn(McpPrincipal(LIB_UID, "desk", false))
    }

    @Test
    fun feedsDelegates() {
        authenticated()
        whenever(library.feeds(any())).thenReturn(mapOf("feeds" to emptyList<Any>()))
        assertTrue(textOf(lib.listFeeds()).contains("\"feeds\""))
    }

    @Test
    fun foldersDelegates() {
        authenticated()
        whenever(library.folders(any())).thenReturn(mapOf("folders" to emptyList<Any>()))
        assertTrue(textOf(lib.listFolders()).contains("\"folders\""))
    }

    @Test
    fun interestsDelegate() {
        authenticated()
        whenever(interests.interests(any())).thenReturn(mapOf("interests" to emptyList<Any>()))
        assertTrue(textOf(apps.listInterests()).contains("\"interests\""))
    }

    @Test
    fun promotionsDelegate() {
        authenticated()
        whenever(interests.promotions(any())).thenReturn(mapOf("rows" to emptyList<Any>()))
        assertTrue(textOf(apps.listPromotions()).contains("\"rows\""))
    }

    @Test
    fun promotionExplanationDelegates() {
        authenticated()
        whenever(interests.explainPromotion(any(), any())).thenReturn(mapOf("promoted" to false))
        assertTrue(textOf(apps.explainPromotion("a1")).contains("promoted"))
    }

    @Test
    fun importStatusDelegates() {
        authenticated()
        whenever(interests.importStatus(any())).thenReturn(mapOf("batches" to emptyList<Any>()))
        assertTrue(textOf(apps.listImportStatus()).contains("\"batches\""))
    }

    private fun textOf(outcome: CallToolOutcome): String {
        assertTrue(outcome is CallToolResult)
        val content = (outcome as CallToolResult).content().single()
        return (content as TextContent).text()
    }
}
