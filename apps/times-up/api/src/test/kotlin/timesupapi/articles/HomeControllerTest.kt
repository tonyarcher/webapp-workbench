package timesupapi.articles

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.post
import timesupapi.feeds.UserEntity
import timesupapi.platform.WebSliceTestBase
import java.util.UUID

class HomeControllerTest : WebSliceTestBase() {
    private fun auth(uid: UUID) {
        val jwt = Jwt.withTokenValue("tok").header("alg", "RS256").claim("sub", "u1")
            .claim("preferred_username", "u1").claim("aud", listOf("times-up")).build()
        whenever(decoder.decode(any())).thenReturn(jwt)
        whenever(users.findBySubject("u1")).thenReturn(UserEntity(id = uid, subject = "u1"))
    }

    private fun body(): String = """{"mode":"today","perFolder":3}"""

    @Test
    fun requiresAuth() {
        mvc.post("/articles/home") {
            contentType = MediaType.APPLICATION_JSON
            content = body()
        }.andExpect { status { isUnauthorized() } }
    }

    @Test
    fun requiresTheVersionHeader() {
        auth(UUID.randomUUID())
        mvc.post("/articles/home") {
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = body()
        }.andExpect { status { isNotFound() } }
    }

    @Test
    fun returnsSections() {
        val uid = UUID.randomUUID()
        auth(uid)
        whenever(homeService.build(any(), any())).thenReturn(
            HomeJson(1, listOf(HomeSectionJson("f1", "World", 1, emptyList()))),
        )
        mvc.post("/articles/home") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = body()
        }.andExpect {
            status { isOk() }
            jsonPath("$.sections[0].title") { value("World") }
            jsonPath("$.sections[0].matched") { value(1) }
        }
    }
}
