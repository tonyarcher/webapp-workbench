package siloapi.articles

import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals

class ArticleControllerPicksTest {
    private val articles: ArticleRepo = mock()
    private val picks: ArticlePicksService = mock()
    private val controller = ArticleController(articles, picks)

    @Test
    fun rankedPicksDefaults() {
        whenever(picks.picks(any(), any(), any(), any(), any())).thenReturn(emptyList())
        val response = controller.rankedPicks(null, null, null, null, null)
        assertEquals(200, response.statusCode.value())
        val termsCaptor = argumentCaptor<List<String>>()
        val feedsCaptor = argumentCaptor<List<UUID>>()
        val sinceCaptor = argumentCaptor<Int>()
        val limitCaptor = argumentCaptor<Int>()
        val capCaptor = argumentCaptor<Int>()
        verify(picks).picks(
            termsCaptor.capture(),
            feedsCaptor.capture(),
            sinceCaptor.capture(),
            limitCaptor.capture(),
            capCaptor.capture(),
        )
        assertEquals(emptyList<String>(), termsCaptor.firstValue)
        assertEquals(emptyList<UUID>(), feedsCaptor.firstValue)
        assertEquals(168, sinceCaptor.firstValue)
        assertEquals(50, limitCaptor.firstValue)
        assertEquals(2, capCaptor.firstValue)
    }

    @Test
    fun rankedPicksPassesThroughProvidedParams() {
        val feedId = UUID.randomUUID()
        whenever(picks.picks(any(), any(), any(), any(), any())).thenReturn(emptyList())
        controller.rankedPicks(listOf("ocean"), listOf(feedId.toString()), 9999, 500, 99)
        verify(picks).picks(listOf("ocean"), listOf(feedId), 720, 100, 10)
    }
}
