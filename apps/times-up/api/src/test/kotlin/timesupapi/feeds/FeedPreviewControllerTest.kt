package timesupapi.feeds

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.post
import timesupapi.platform.WebSliceTestBase
import java.util.UUID

class FeedPreviewControllerTest : WebSliceTestBase() {
    private fun stubAuth() {
        whenever(decoder.decode(any())).thenReturn(
            Jwt.withTokenValue(
                "tok",
            ).header("alg", "RS256").claim("sub", "u1").claim("aud", listOf("times-up")).build(),
        )
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = UUID.randomUUID(), label = "identity", subject = "u1", username = "alice"),
        )
    }

    @Test
    fun previewReturnsQualitySignals() {
        stubAuth()
        val preview = FeedPreviewJson(
            url = "https://example.com/feed",
            title = "Example Feed",
            siteUrl = "https://example.com",
            itemCount = 12,
            lastPublishedAt = 1_700_000_000_000L,
            averageIntervalHours = 24,
            recentItems = listOf(FeedPreviewItem("Hello", 1_700_000_000_000L, "https://example.com/1")),
        )
        whenever(feedPreviewService.preview("https://example.com/feed")).thenReturn(preview)
        mvc.post("/feeds/preview") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"url":"https://example.com/feed"}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.title") { value("Example Feed") }
            jsonPath("$.itemCount") { value(12) }
            jsonPath("$.recentItems[0].title") { value("Hello") }
            jsonPath("$.averageIntervalHours") { value(24) }
        }
    }
}
