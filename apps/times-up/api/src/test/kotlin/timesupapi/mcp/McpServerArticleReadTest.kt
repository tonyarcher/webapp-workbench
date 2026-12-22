package timesupapi.mcp

import com.fasterxml.jackson.databind.ObjectMapper
import io.modelcontextprotocol.modern.McpSchema.CallToolOutcome
import io.modelcontextprotocol.modern.McpSchema.CallToolResult
import io.modelcontextprotocol.modern.McpSchema.TextContent
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.any
import org.mockito.kotlin.anyOrNull
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException
import java.util.UUID

private val READ_UID: UUID = UUID.fromString("77777777-7777-7777-7777-777777777777")

/** Reads delegate with the caller's identity on the Spring AI transport. */
class McpServerArticleReadTest {
    private val principals: McpPrincipalService = mock()
    private val articles: McpArticleTools = mock()
    private val tools = McpServerArticleTools(principals, articles, ObjectMapper())

    private fun authenticated() {
        whenever(principals.current()).thenReturn(McpPrincipal(READ_UID, "desk", false))
    }

    @Test
    fun searchDelegates() {
        authenticated()
        whenever(
            articles.search(any(), any(), anyOrNull(), anyOrNull()),
        ).thenReturn(mapOf("articles" to emptyList<Any>()))
        assertTrue(textOf(tools.searchArticles("q")).contains("\"articles\""))
    }

    @Test
    fun summaryDelegates() {
        authenticated()
        whenever(articles.summary(any(), any())).thenReturn(mapOf("title" to "A story"))
        assertTrue(textOf(tools.openSummary("a1")).contains("A story"))
    }

    @Test
    fun bodyDelegates() {
        authenticated()
        whenever(articles.body(any(), any())).thenReturn(mapOf("content" to "<p>body</p>"))
        assertTrue(textOf(tools.fetchBody("a1")).contains("body"))
    }

    @Test
    fun quoteDelegates() {
        authenticated()
        whenever(articles.quote(any(), any())).thenReturn(mapOf("link" to "https://example.com/a1"))
        assertTrue(textOf(tools.quoteHighlight("a1")).contains("example.com"))
    }

    @Test
    fun missingIdentityIsRejected() {
        whenever(principals.current()).thenThrow(ApiException(HttpStatus.UNAUTHORIZED, "x"))
        val err = assertThrows<ApiException> { tools.searchArticles("q") }
        assertEquals(HttpStatus.UNAUTHORIZED, err.status)
    }

    private fun textOf(outcome: CallToolOutcome): String {
        assertTrue(outcome is CallToolResult)
        val content = (outcome as CallToolResult).content().single()
        return (content as TextContent).text()
    }
}
