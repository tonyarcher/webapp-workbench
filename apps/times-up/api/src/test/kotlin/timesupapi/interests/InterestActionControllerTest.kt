package timesupapi.interests

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import timesupapi.feeds.UserEntity
import timesupapi.feeds.UserRepo
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import java.util.UUID

@WebMvcTest(InterestActionController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class)
class InterestActionControllerTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var actions: InterestActionLogService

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
