package timesupapi.usage

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.get
import timesupapi.feeds.UserEntity
import timesupapi.platform.WebSliceTestBase
import java.time.LocalDate
import java.util.UUID

private fun trendsJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

class TrendsControllerTest : WebSliceTestBase() {
    @Test
    fun disabledUsageAnswersNotFound() {
        val uid = UUID.randomUUID()
        whenever(decoder.decode(any())).thenReturn(trendsJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
        whenever(usageEnabled.value).thenReturn(false)
        whenever(trendsService.trends(any<LocalDate>())).thenReturn(
            TrendsJson(from = LocalDate.parse("2026-12-02"), to = LocalDate.parse("2026-12-08"), rows = emptyList()),
        )

        mvc.get("/usage/trends") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isNotFound() }
        }
    }
}
