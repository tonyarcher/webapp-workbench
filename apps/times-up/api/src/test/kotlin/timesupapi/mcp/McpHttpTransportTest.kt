package timesupapi.mcp

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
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
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import java.util.UUID

/**
 * The hand-rolled POST /mcp transport answers tools/list over HTTP with the
 * same consent gate as the Spring AI MODERN transport (issue #285).
 */
@WebMvcTest(McpController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class, McpPrincipalService::class)
class McpHttpTransportTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var dispatcher: McpToolDispatcher

    private fun mcpJwt(subject: String, writes: Boolean): Jwt = Jwt.withTokenValue("tok")
        .header("alg", "RS256")
        .claim("sub", subject)
        .claim("preferred_username", "mcp-user")
        .claim("aud", listOf("times-up"))
        .claim("mcp_client_id", "desk")
        .claim("mcp_writes", writes)
        .build()

    private fun auth(writes: Boolean) {
        val subject = UUID.randomUUID().toString()
        whenever(decoder.decode(any())).thenReturn(mcpJwt(subject, writes))
        whenever(users.findBySubject(subject)).thenReturn(UserEntity(id = UUID.randomUUID(), subject = subject))
    }

    private fun toolsList(): String {
        val res = mvc.post("/mcp") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = """{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}"""
        }.andReturn()
        assertEquals(200, res.response.status)
        return res.response.contentAsString
    }

    @Test
    fun toolsListHidesWritesWithoutConsent() {
        auth(false)
        val body = toolsList()
        assertTrue(body.contains("list_feeds"))
        assertFalse(body.contains("star_article"))
    }

    @Test
    fun toolsListAdvertisesWritesWithConsent() {
        auth(true)
        val body = toolsList()
        assertTrue(body.contains("list_feeds"))
        assertTrue(body.contains("star_article"))
    }

    @Test
    fun toolCallWrapsResultAsText() {
        auth(true)
        whenever(dispatcher.execute(any(), any(), any())).thenReturn(mapOf("ok" to true))
        val res = mvc.post("/mcp") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = """{"jsonrpc":"2.0","id":2,"method":"tools/call",""" +
                """"params":{"name":"list_feeds","arguments":{}}}"""
        }.andReturn()
        assertEquals(200, res.response.status)
        assertTrue(res.response.contentAsString.contains("""{\"ok\":true}"""))
    }

    @Test
    fun missingTokenIsUnauthorized() {
        val res = mvc.post("/mcp") {
            header("X-Api-Version", "1")
            contentType = MediaType.APPLICATION_JSON
            content = """{"jsonrpc":"2.0","id":3,"method":"tools/list","params":{}}"""
        }.andReturn()
        assertEquals(401, res.response.status)
        assertTrue(res.response.contentAsString.contains("unauthorized"))
    }

    @Test
    fun missingVersionIsUnknownRoute() {
        auth(false)
        val res = mvc.post("/mcp") {
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = """{"jsonrpc":"2.0","id":4,"method":"tools/list","params":{}}"""
        }.andReturn()
        assertEquals(404, res.response.status)
    }
}
