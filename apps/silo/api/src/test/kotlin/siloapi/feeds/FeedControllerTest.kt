package siloapi.feeds

import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import siloapi.web.ErrorAdvice
import java.util.Optional
import java.util.UUID
import kotlin.test.Test

class FeedControllerTest {
    private val feeds: FeedRepo = mock()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(FeedController(feeds))
        .setControllerAdvice(ErrorAdvice())
        .build()

    @Test
    fun listsFeeds() {
        val id = UUID.randomUUID()
        whenever(feeds.findAll()).thenReturn(listOf(FeedEntity(id = id, xmlUrl = "https://x/feed.xml", title = "X")))
        mvc.perform(get("/feeds").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$[0].title").value("X"))
            .andExpect(jsonPath("$[0].xmlUrl").value("https://x/feed.xml"))
    }

    @Test
    fun getsOneFeed() {
        val id = UUID.randomUUID()
        whenever(feeds.findById(id)).thenReturn(Optional.of(FeedEntity(id = id, title = "One")))
        mvc.perform(get("/feeds/$id").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.title").value("One"))
    }

    @Test
    fun missingFeedIs404() {
        val id = UUID.randomUUID()
        whenever(feeds.findById(id)).thenReturn(Optional.empty())
        mvc.perform(get("/feeds/$id").header("X-Api-Version", "1"))
            .andExpect(status().isNotFound)
            .andExpect(jsonPath("$.error").value("feed not found"))
    }

    @Test
    fun badIdIs400() {
        mvc.perform(get("/feeds/not-a-uuid").header("X-Api-Version", "1"))
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.error").value("invalid feed id"))
    }

    @Test
    fun nullIdFallsBackToZeroUuid() {
        val json = FeedEntity(title = "NoId").toJson()
        kotlin.test.assertEquals(UUID(0, 0), json.id)
    }
}
