package timesupapi.facets
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import timesupapi.feeds.UserEntity
import timesupapi.feeds.UserRepo
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import java.util.UUID

private fun facetJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

@WebMvcTest(FacetController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class)
class FacetControllerTest {
    @Autowired lateinit var mvc: MockMvc

    @MockitoBean lateinit var decoder: JwtDecoder

    @MockitoBean lateinit var users: UserRepo

    @MockitoBean lateinit var facets: FacetService

    private val uid = UUID.randomUUID()

    @BeforeEach
    fun auth() {
        whenever(decoder.decode(any())).thenReturn(facetJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
        whenever(facets.facets(any(), any())).thenReturn(
            FacetResponseJson(
                3,
                false,
                listOf(FacetDimensionJson("feed", "Feed", listOf(FacetValueJson("f1", "Daily", 3)))),
            ),
        )
    }

    @Test
    fun facetsReturnsDimensions() {
        mvc.get("/articles/facets?q=batteries") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }
            .andExpect {
                status { isOk() }
                jsonPath("$.totalScanned") { value(3) }
                jsonPath("$.dimensions[0].values[0].label") { value("Daily") }
            }
        verify(facets).facets(eq(uid), eq("batteries"))
    }

    @Test
    fun facetsRequiresVersionHeader() {
        mvc.get("/articles/facets") {
            header("Authorization", "Bearer good")
        }
            .andExpect { status { isNotFound() } }
    }

    @Test
    fun facetsWithoutQueryUsesEmptyText() {
        mvc.get("/articles/facets") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }
            .andExpect { status { isOk() } }
        verify(facets).facets(eq(uid), eq(""))
    }
}
