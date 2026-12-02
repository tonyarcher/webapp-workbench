package timesupapi.feeds

import org.hamcrest.Matchers
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.post
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import java.util.UUID

private fun migrateJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

@WebMvcTest(MigrateController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class)
class MigrateControllerTest {
    @Autowired lateinit var mvc: MockMvc

    @MockitoBean lateinit var decoder: JwtDecoder

    @MockitoBean lateinit var users: UserRepo

    @MockitoBean lateinit var migrate: MigrateService

    private fun stubAuth(uid: UUID) {
        whenever(decoder.decode(any())).thenReturn(migrateJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
    }

    @Test
    fun missingBodyReturns400() {
        val uid = UUID.randomUUID()
        stubAuth(uid)
        mvc.post("/migrate/library") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
        }.andExpect { status { isBadRequest() } }
    }

    @Test
    fun validBodyDelegatesToService() {
        val uid = UUID.randomUUID()
        stubAuth(uid)
        whenever(migrate.run(any(), any())).thenReturn(MigrateResult(1, 2, 3))
        mvc.post("/migrate/library") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = "{}"
        }.andExpect {
            status { isOk() }
            jsonPath("$.feedsAdded") { value(1) }
            jsonPath("$.foldersAdded") { value(2) }
            jsonPath("$.statesQueued") { value(3) }
        }
    }
}
