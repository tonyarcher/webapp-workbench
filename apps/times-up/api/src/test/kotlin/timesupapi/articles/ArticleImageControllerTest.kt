package timesupapi.articles

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.whenever
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.post
import timesupapi.feeds.UserEntity
import timesupapi.platform.WebSliceTestBase
import java.util.UUID

private fun imageJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("aud", listOf("times-up"))
    .build()

class ArticleImageControllerTest : WebSliceTestBase() {

    @Test
    fun returnsTheDiscoveredImage() {
        whenever(decoder.decode(any())).thenReturn(imageJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(UserEntity(id = UUID.randomUUID(), subject = "u1"))
        whenever(articleImageService.findForUser(any(), eq("a1"))).thenReturn(
            ArticleImageResult("https://cdn.example.com/hero.jpg", true),
        )

        mvc.post("/articles/a1/image") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.image") { value("https://cdn.example.com/hero.jpg") }
            jsonPath("$.fetched") { value(true) }
        }
    }
}
