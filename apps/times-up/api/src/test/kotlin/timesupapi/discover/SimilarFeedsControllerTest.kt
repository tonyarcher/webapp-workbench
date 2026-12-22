package timesupapi.discover

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.whenever
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.get
import timesupapi.feeds.UserEntity
import timesupapi.platform.WebSliceTestBase
import java.time.Instant
import java.util.UUID

private fun similarJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

class SimilarFeedsControllerTest : WebSliceTestBase() {

    private fun stubSimilar(uid: UUID, feedA: UUID, feedC: UUID) {
        whenever(decoder.decode(any())).thenReturn(similarJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
        whenever(similarFeedsService.similar(eq(uid), eq(feedA), any<Instant>())).thenReturn(
            SimilarFeedsJson(
                feedId = feedA.toString(),
                feedTitle = "Feed A",
                recommendations = listOf(
                    SimilarFeedJson(
                        feedId = feedC.toString(),
                        title = "Feed C",
                        xmlUrl = "https://c.example/feed",
                        coReaders = 12,
                        reasons = listOf("12 readers also follow this feed"),
                    ),
                ),
            ),
        )
    }

    @Test
    fun similarReturnsRecommendations() {
        val uid = UUID.randomUUID()
        val feedA = UUID.randomUUID()
        val feedC = UUID.randomUUID()
        stubSimilar(uid, feedA, feedC)

        mvc.get("/feeds/$feedA/similar") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.feedTitle") { value("Feed A") }
            jsonPath("$.recommendations[0].title") { value("Feed C") }
            jsonPath("$.recommendations[0].coReaders") { value(12) }
        }
    }
}
