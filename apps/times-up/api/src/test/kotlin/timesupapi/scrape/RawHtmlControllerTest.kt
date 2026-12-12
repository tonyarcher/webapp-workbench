package timesupapi.scrape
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
import timesupapi.feeds.UserEntity
import timesupapi.feeds.UserRepo
import timesupapi.fetch.PageFetcher
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import java.util.UUID

/** Browser-render fetch: raw page HTML (scripts intact) for the in-browser renderer. */
@WebMvcTest(RawHtmlController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class)
class RawHtmlControllerTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var pages: PageFetcher

    private fun stubAuth() {
        whenever(decoder.decode(any())).thenReturn(
            Jwt.withTokenValue("tok")
                .header("alg", "RS256")
                .claim("sub", "u1")
                .claim("aud", listOf("times-up"))
                .build(),
        )
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = UUID.randomUUID(), label = "identity", subject = "u1", username = "alice"),
        )
    }

    private fun rawHtml(body: String) = mvc.post("/sources/raw-html") {
        header("X-Api-Version", "1")
        header("Authorization", "Bearer good")
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    @Test
    fun missingAuthIsRejected() {
        mvc.post("/sources/raw-html") {
            header("X-Api-Version", "1")
            contentType = MediaType.APPLICATION_JSON
            content = """{"url":"https://example.com/blog"}"""
        }.andExpect { status { isUnauthorized() } }
    }

    @Test
    fun rejectsANonHttpUrl() {
        stubAuth()
        rawHtml("""{"url":"ftp://example.com/blog"}""").andExpect {
            status { isBadRequest() }
            jsonPath("$.error") { value("Invalid URL (must be http/https)") }
        }
    }

    @Test
    fun reportsFetchFailure() {
        stubAuth()
        whenever(pages.fetchHtml("https://example.com/blog")).thenThrow(IllegalStateException("down"))
        rawHtml("""{"url":"https://example.com/blog"}""").andExpect {
            status { isBadRequest() }
            jsonPath("$.error") { value("Could not fetch page: down") }
        }
    }

    @Test
    fun returnsRawHtmlWithScriptsIntact() {
        stubAuth()
        val html = "<html><head><script>window.__items=[1]</script></head><body><p>hi</p></body></html>"
        whenever(pages.fetchHtml("https://example.com/blog")).thenReturn(html)
        rawHtml("""{"url":"https://example.com/blog"}""").andExpect {
            status { isOk() }
            jsonPath("$.html") { value(html) }
            jsonPath("$.finalUrl") { value("https://example.com/blog") }
        }
    }
}
