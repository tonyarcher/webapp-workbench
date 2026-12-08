package timesupapi.readingpage

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.content
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import timesupapi.feeds.UserEntity
import timesupapi.feeds.UserRepo
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import java.util.UUID

private fun pageJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

@WebMvcTest(ReadingPageController::class, ReadingPagePublicController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class)
class ReadingPageControllerTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var service: ReadingPageService

    private fun stubAuth(uid: UUID) {
        whenever(decoder.decode(any())).thenReturn(pageJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
    }

    @Test
    fun publishReturnsSlugAndToken() {
        val uid = UUID.randomUUID()
        stubAuth(uid)
        whenever(service.publish(eq(uid), any())).thenReturn(PublishResult(slug = "my-week", token = "sekret"))
        mvc.post("/reading-page") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"slug":"my-week","title":"My Week","html":"<p>hi</p>"}"""
        }.andExpect {
            status { isOk() }
            content { jsonPath("$.slug") { value("my-week") } }
            content { jsonPath("$.token") { value("sekret") } }
        }
    }

    @Test
    fun publicServeReturnsHtmlWithoutAuth() {
        whenever(service.serve(eq("my-week"), eq("sekret"))).thenReturn("<p>hi</p>")
        mvc.perform(
            org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                .get("/reading/my-week").queryParam("t", "sekret"),
        ).andExpect(status().isOk())
            .andExpect(content().contentTypeCompatibleWith(MediaType.TEXT_HTML))
            .andExpect(content().string("<p>hi</p>"))
    }

    @Test
    fun revokeRequiresVersionHeader() {
        val uid = UUID.randomUUID()
        stubAuth(uid)
        mvc.perform(
            delete("/reading-page/my-week")
                .header("Authorization", "Bearer good"),
        ).andExpect(status().isNotFound())
    }
}
