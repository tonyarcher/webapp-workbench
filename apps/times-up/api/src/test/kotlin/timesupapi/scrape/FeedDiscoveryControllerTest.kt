package timesupapi.scrape
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.post
import timesupapi.feeds.UserEntity
import timesupapi.platform.WebSliceTestBase
import java.util.UUID

class FeedDiscoveryControllerTest : WebSliceTestBase() {
    private fun stubAuth() {
        whenever(decoder.decode(any())).thenReturn(
            Jwt.withTokenValue("tok")
                .header("alg", "RS256")
                .claim("sub", "u1")
                .claim("aud", listOf("times-up"))
                .build(),
        )
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = UUID.randomUUID(), label = "identity", subject = "u1", username = "alice"),
        )
    }

    private fun discover(body: String) = mvc.post("/sources/discover") {
        header("X-Api-Version", "1")
        header("Authorization", "Bearer good")
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    @Test
    fun returnsDiscoveredFeeds() {
        stubAuth()
        whenever(feedDiscoveryService.discover(any())).thenReturn(
            DiscoveryResult(
                "https://example.com/",
                "Site",
                listOf(
                    DiscoveredFeed("https://example.com/feed.xml", "Main", "rss", "advertised", 0.9f, listOf("One")),
                ),
            ),
        )
        discover("""{"url":"https://example.com/"}""").andExpect {
            status { isOk() }
            jsonPath("$.feeds.length()") { value(1) }
            jsonPath("$.feeds[0].recentTitles[0]") { value("One") }
        }
    }

    @Test
    fun validatesVersionAndAuth() {
        mvc.post("/sources/discover") {
            header("X-Api-Version", "1")
            contentType = MediaType.APPLICATION_JSON
            content = """{"url":"https://example.com/"}"""
        }.andExpect { status { isUnauthorized() } }
        stubAuth()
        mvc.post("/sources/discover") {
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"url":"https://example.com/"}"""
        }.andExpect { status { isNotFound() } }
    }
}
