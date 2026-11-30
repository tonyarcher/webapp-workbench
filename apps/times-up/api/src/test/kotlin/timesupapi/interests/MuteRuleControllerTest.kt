package timesupapi.interests

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.http.MediaType
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.put
import timesupapi.feeds.UserEntity
import timesupapi.feeds.UserRepo
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.RequestIds
import timesupapi.platform.SecurityConfig
import timesupapi.platform.requestLogFields
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFalse

@WebMvcTest(MuteRuleController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class)
class MuteRuleControllerTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var mutes: MuteService

    @MockitoBean
    lateinit var lane: PromotionLaneService

    @Test
    fun `lists and syncs versioned rules`() {
        val userId = auth()
        val response = MuteRulesResponse(2, emptyList())
        whenever(mutes.snapshot(userId)).thenReturn(response)
        whenever(mutes.sync(userId, 1, emptyList())).thenReturn(response)

        mvc.get("/interests/mutes") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.version") { value(2) }
        }
        mvc.put("/interests/mutes") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"expectedVersion":1,"rules":[]}"""
        }.andExpect { status { isOk() } }
        verify(lane).invalidate(userId)
    }

    @Test
    fun `stale writes return the current rules without logging terms`() {
        val userId = auth()
        whenever(mutes.sync(any(), any(), any())).thenThrow(
            MuteSyncConflictException(MuteConflictResponse(version = 4, rules = emptyList())),
        )

        mvc.put("/interests/mutes") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = """{"expectedVersion":3,"rules":[]}"""
        }.andExpect {
            status { isConflict() }
            jsonPath("$.error") { value("mute rules changed") }
            jsonPath("$.version") { value(4) }
        }
    }

    @Test
    fun `request logs exclude mute rule text`() {
        val request = MockHttpServletRequest("PUT", "/interests/mutes")
        request.setContent("private mute term".toByteArray())
        val fields = requestLogFields(request, MockHttpServletResponse(), RequestIds("req"), System.nanoTime())

        assertEquals("/interests/mutes", fields["path"])
        assertFalse(fields.values.any { it?.toString()?.contains("private") == true })
    }

    private fun auth(userId: UUID = UUID.randomUUID()): UUID {
        whenever(decoder.decode(any())).thenReturn(
            Jwt.withTokenValue(
                "tok",
            ).header("alg", "RS256").claim("sub", "u1").claim("aud", listOf("times-up")).build(),
        )
        whenever(users.findBySubject("u1")).thenReturn(UserEntity(id = userId, subject = "u1"))
        return userId
    }
}
