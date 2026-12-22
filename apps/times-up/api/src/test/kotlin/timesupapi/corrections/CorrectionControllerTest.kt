package timesupapi.corrections
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.whenever
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.get
import timesupapi.feeds.UserEntity
import timesupapi.platform.WebSliceTestBase
import java.util.UUID

private fun correctionJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

class CorrectionControllerTest : WebSliceTestBase() {
    private val uid = UUID.randomUUID()
    private val feedId = UUID.randomUUID()

    @BeforeEach
    fun auth() {
        whenever(decoder.decode(any())).thenReturn(correctionJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(feedId))
        whenever(corrections.recent(any(), any(), any(), any())).thenReturn(emptyList())
    }

    @Test
    fun listDefaultsTo72Hours50() {
        mvc.get("/corrections") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }
            .andExpect {
                status { isOk() }
                jsonPath("$.items") { isEmpty() }
            }
        org.mockito.kotlin.verify(corrections).recent(eq(listOf(feedId)), eq(72), eq(50), any())
    }

    @Test
    fun listPassesParams() {
        mvc.get("/corrections?hours=24&limit=5") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }
            .andExpect { status { isOk() } }
        org.mockito.kotlin.verify(corrections).recent(eq(listOf(feedId)), eq(24), eq(5), any())
    }

    @Test
    fun listRequiresVersionHeader() {
        mvc.get("/corrections") {
            header("Authorization", "Bearer good")
        }
            .andExpect { status { isNotFound() } }
    }
}
