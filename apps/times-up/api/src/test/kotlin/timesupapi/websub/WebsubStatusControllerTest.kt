package timesupapi.websub

import org.junit.jupiter.api.Test
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.UserEntity
import timesupapi.feeds.UserRepo
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import java.util.UUID

private fun statusJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("aud", listOf("times-up"))
    .build()

@WebMvcTest(WebsubStatusController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class)
class WebsubStatusControllerTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var feeds: FeedRepo

    @MockitoBean
    lateinit var subs: WebsubService

    private val uid = UUID.randomUUID()
    private val feedId = UUID.randomUUID()

    private fun stubAuth() {
        whenever(decoder.decode(org.mockito.kotlin.any())).thenReturn(statusJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
    }

    @Test
    fun returnsRowStatus() {
        stubAuth()
        whenever(feeds.existsById(feedId)).thenReturn(true)
        whenever(subs.statusFor(feedId)).thenReturn(
            WebsubStatusJson(feedId.toString(), "active", "https://hub.example.com/p", 123L),
        )
        mvc.get("/feeds/$feedId/websub") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.status") { value("active") }
            jsonPath("$.hubUrl") { value("https://hub.example.com/p") }
        }
    }

    @Test
    fun missingFeedIsNotFound() {
        stubAuth()
        whenever(feeds.existsById(feedId)).thenReturn(false)
        mvc.get("/feeds/$feedId/websub") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isNotFound() }
        }
    }

    @Test
    fun pollingWhenNoRow() {
        stubAuth()
        whenever(feeds.existsById(feedId)).thenReturn(true)
        whenever(subs.statusFor(feedId)).thenReturn(
            WebsubStatusJson(feedId.toString(), "polling", null, null),
        )
        mvc.get("/feeds/$feedId/websub") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.status") { value("polling") }
        }
    }
}
