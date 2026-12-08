package timesupapi.usage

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
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import timesupapi.feeds.UserEntity
import timesupapi.feeds.UserRepo
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import java.time.LocalDate
import java.util.UUID

private fun trendsJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

@WebMvcTest(TrendsController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class)
class TrendsControllerTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var service: TrendsService

    @MockitoBean
    lateinit var usageEnabled: UsageEnabled

    @Test
    fun disabledUsageAnswersNotFound() {
        val uid = UUID.randomUUID()
        whenever(decoder.decode(any())).thenReturn(trendsJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
        whenever(usageEnabled.value).thenReturn(false)
        whenever(service.trends(any<LocalDate>())).thenReturn(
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
