package siloapi.articles

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.data.domain.Pageable
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import siloapi.web.ErrorAdvice
import java.util.Optional
import java.util.UUID
import kotlin.test.Test

class ArticleControllerTest {
    // Shared setup: JUnit creates a fresh test instance per method, so
    // per-instance MockMvcBuilders paid full Spring test setup five times
    // (measured: this class took 3.6s, the 404 test alone 3.3s).
    companion object {
        private val articles: ArticleRepo = mock()
        private val picks: ArticlePicksService = mock()
        private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(ArticleController(articles, picks))
            .setControllerAdvice(ErrorAdvice())
            .build()
    }

    @org.junit.jupiter.api.BeforeEach
    fun resetMock() {
        org.mockito.Mockito.reset(articles)
    }

    @Test
    fun listsByFeed() {
        val feedId = UUID.randomUUID()
        val article = ArticleEntity(id = "a1", feedId = feedId, title = "Hello")
        whenever(articles.findByFeedIdOrderByPublishedAtDesc(any(), any<Pageable>()))
            .thenReturn(listOf(article))
        mvc.perform(get("/articles").param("feedId", feedId.toString()).header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$[0].title").value("Hello"))
            .andExpect(jsonPath("$[0].id").value("a1"))
    }

    @Test
    fun limitIsClamped() {
        val feedId = UUID.randomUUID()
        whenever(articles.findByFeedIdOrderByPublishedAtDesc(any(), any<Pageable>()))
            .thenReturn(emptyList())
        val captor = org.mockito.kotlin.argumentCaptor<Pageable>()
        mvc.perform(
            get("/articles").param("feedId", feedId.toString()).param("limit", "500")
                .header("X-Api-Version", "1"),
        )
            .andExpect(status().isOk)
        mvc.perform(
            get("/articles").param("feedId", feedId.toString()).param("limit", "0")
                .header("X-Api-Version", "1"),
        )
            .andExpect(status().isOk)
        org.mockito.kotlin.verify(articles, org.mockito.kotlin.times(2))
            .findByFeedIdOrderByPublishedAtDesc(any(), captor.capture())
        val sizes = captor.allValues.map { it.pageSize }
        kotlin.test.assertEquals(listOf(100, 1), sizes)
    }

    @Test
    fun listsRecentAcrossFeeds() {
        val article = ArticleEntity(id = "r1", title = "Recent everywhere")
        whenever(articles.findByOrderByPublishedAtDesc(any<Pageable>())).thenReturn(listOf(article))
        mvc.perform(get("/articles/recent").param("limit", "5").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$[0].title").value("Recent everywhere"))
            .andExpect(jsonPath("$[0].id").value("r1"))
    }

    @Test
    fun badFeedIdIs400() {
        mvc.perform(get("/articles").param("feedId", "nope").header("X-Api-Version", "1"))
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.error").value("invalid feed id"))
    }

    @Test
    fun getsOneArticle() {
        whenever(articles.findById("a1")).thenReturn(Optional.of(ArticleEntity(id = "a1", title = "One")))
        mvc.perform(get("/articles/a1").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.title").value("One"))
    }

    @Test
    fun missingArticleIs404() {
        whenever(articles.findById("gone")).thenReturn(Optional.empty())
        mvc.perform(get("/articles/gone").header("X-Api-Version", "1"))
            .andExpect(status().isNotFound)
            .andExpect(jsonPath("$.error").value("article not found"))
    }
}
