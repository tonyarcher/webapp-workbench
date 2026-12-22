package timesupapi.mcp

import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.data.domain.Pageable
import timesupapi.articles.ArticleListQuery
import timesupapi.articles.ArticleRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.storage.BodyStore
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals

class McpArticleToolsSearchTest {
    private val listQuery: ArticleListQuery = mock()
    private val tools = McpArticleTools(
        listQuery,
        mock<ArticleRepo>(),
        mock<SubscriptionRepo>(),
        mock<BodyStore>(),
        mock(),
    )
    private val userId = UUID.randomUUID()

    @Test
    fun searchQueriesTheRequestedWindowAndEchoesIt() {
        whenever(listQuery.findAll(any(), any())).thenReturn(emptyList())

        val result = tools.search(userId, "energy", limit = LIMIT, offset = OFFSET) as Map<*, *>

        val page = argumentCaptor<Pageable>()
        verify(listQuery).findAll(any(), page.capture())
        assertEquals(0, page.firstValue.pageNumber)
        assertEquals(START_PLUS_SIZE, page.firstValue.pageSize)
        assertEquals(LIMIT, result["limit"])
        assertEquals(OFFSET, result["offset"])
    }

    private companion object {
        const val LIMIT = 20
        const val OFFSET = 30
        const val START_PLUS_SIZE = OFFSET + LIMIT
    }
}
