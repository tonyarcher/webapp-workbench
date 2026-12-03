package timesupapi.fetch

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

private fun proxyJwt(): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", "u1")
    .claim("aud", listOf("times-up"))
    .build()

@WebMvcTest(ImageProxyController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class)
class ImageProxyControllerTest {
    @Autowired lateinit var mvc: MockMvc

    @MockitoBean lateinit var decoder: JwtDecoder

    @MockitoBean lateinit var images: ImageProxyService

    @MockitoBean lateinit var users: timesupapi.feeds.UserRepo

    private fun auth() {
        whenever(decoder.decode(any())).thenReturn(proxyJwt())
        whenever(users.findBySubject("u1")).thenReturn(
            timesupapi.feeds.UserEntity(id = java.util.UUID.randomUUID(), subject = "u1"),
        )
    }

    @Test
    fun streamsImageBytesWithContentType() {
        auth()
        whenever(images.fetch("https://cdn.example/p.png"))
            .thenReturn(ProxiedImage(byteArrayOf(1, 2, 3), "image/png"))
        mvc.post("/images/fetch") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"url":"https://cdn.example/p.png"}"""
        }.andExpect {
            status { isOk() }
            content { contentType("image/png") }
            content { bytes(byteArrayOf(1, 2, 3)) }
        }
    }

    @Test
    fun requiresAuth() {
        mvc.post("/images/fetch") {
            header("X-Api-Version", "1")
            contentType = MediaType.APPLICATION_JSON
            content = """{"url":"https://cdn.example/p.png"}"""
        }.andExpect { status { isUnauthorized() } }
    }

    @Test
    fun rejectsBlankUrl() {
        auth()
        whenever(images.fetch("")).thenThrow(
            timesupapi.platform.ApiException(
                org.springframework.http.HttpStatus.BAD_REQUEST,
                "invalid image URL",
            ),
        )
        mvc.post("/images/fetch") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"url":""}"""
        }.andExpect { status { isBadRequest() } }
    }

    @Test
    fun rejectsMissingUrl() {
        auth()
        whenever(images.fetch("")).thenThrow(
            timesupapi.platform.ApiException(
                org.springframework.http.HttpStatus.BAD_REQUEST,
                "invalid image URL",
            ),
        )
        mvc.post("/images/fetch") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{}"""
        }.andExpect { status { isBadRequest() } }
    }
}
