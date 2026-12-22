package timesupapi.interests

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.get
import timesupapi.feeds.UserEntity
import timesupapi.platform.WebSliceTestBase
import java.util.UUID

class InterestActionControllerTest : WebSliceTestBase() {
    @Test
    fun `lists redacted actions for the signed-in user`() {
        val userId = UUID.randomUUID()
        auth(userId)
        whenever(actions.recent(userId, 5)).thenReturn(
            listOf(
                InterestActionLogEntity(
                    userId = userId,
                    kind = "promotion",
                    processed = 2,
                    total = 10,
                    durationMs = 4,
                ),
            ),
        )

        mvc.get("/interests/actions?limit=5") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$[0].kind") { value("promotion") }
            jsonPath("$[0].processed") { value(2) }
            jsonPath("$[0].total") { value(10) }
            jsonPath("$[0].durationMs") { value(4) }
        }
    }

    @Test
    fun `missing limit uses the default`() {
        val userId = UUID.randomUUID()
        auth(userId)
        whenever(actions.recent(userId, 20)).thenReturn(emptyList())

        mvc.get("/interests/actions") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect { status { isOk() } }
    }

    private fun auth(userId: UUID) {
        whenever(decoder.decode(any())).thenReturn(
            Jwt.withTokenValue(
                "tok",
            ).header("alg", "RS256").claim("sub", "u1").claim("aud", listOf("times-up")).build(),
        )
        whenever(users.findBySubject("u1")).thenReturn(UserEntity(id = userId, subject = "u1"))
    }
}
