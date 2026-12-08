package timesupapi.ask

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.isNull
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.http.HttpMethod
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import timesupapi.feeds.UserEntity
import timesupapi.feeds.UserRepo
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import java.util.UUID

private fun askJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

@WebMvcTest(AskController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class)
class AskControllerTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var service: AskService

    private fun stubAuth(uid: UUID) {
        whenever(decoder.decode(any())).thenReturn(askJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
    }

    private fun stubAsk(uid: UUID) {
        whenever(service.ask(any(), any<String>(), any(), isNull(), isNull(), any())).thenReturn(
            listOf(AskResult(articleId = "a1", title = "Story", text = "excerpt", score = 0.9)),
        )
    }

    @Test
    fun queryMethodAsksWithBody() {
        val uid = UUID.randomUUID()
        stubAuth(uid)
        stubAsk(uid)
        val actions = mvc.perform(
            request(HttpMethod.QUERY, "/ask")
                .header("X-Api-Version", "1")
                .header("Authorization", "Bearer good")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""{"question":"what happened"}"""),
        )
        verify(service).ask(any(), any(), any(), isNull(), isNull(), any())
        actions.andExpect(status().isOk())
            .andExpect(jsonPath("$.results[0].title").value("Story"))
    }

    @Test
    fun postMethodStillAsks() {
        val uid = UUID.randomUUID()
        stubAuth(uid)
        stubAsk(uid)
        mvc.post("/ask") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"question":"what happened"}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.results[0].title") { value("Story") }
        }
    }
}
