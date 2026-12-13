package eightballapi.web

import eightballapi.wire.JevRankService
import eightballapi.wire.RankResult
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
import kotlin.test.assertEquals

@WebMvcTest(WireRankController::class)
@Import(SecurityConfig::class)
class WireRankRoutesTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var ranker: JevRankService

    private fun auth() {
        whenever(decoder.decode(any())).thenReturn(
            Jwt.withTokenValue("tok")
                .header("alg", "ES256")
                .claim("sub", "u1")
                .claim("preferred_username", "alice")
                .claim("aud", listOf("eightball"))
                .build(),
        )
    }

    private fun rankBody(candidates: String): String =
        """{"hookText":"Senate leaders near a deal","candidates":[$candidates]}"""

    @Test
    fun unauthenticatedIs401() {
        val res = mvc.post("/api/v1/wire/rank") {
            header("X-Api-Version", "1")
            contentType = MediaType.APPLICATION_JSON
            content = rankBody("""{"id":"a","text":"House counters"}""")
        }.andReturn()
        assertEquals(401, res.response.status)
    }

    @Test
    fun ranksCandidates() {
        auth()
        whenever(ranker.enabled).thenReturn(true)
        whenever(ranker.rankContinuations(any(), any())).thenReturn(RankResult(mapOf("a" to 0.91), "jev-1.14.0"))
        val res = mvc.post("/api/v1/wire/rank") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = rankBody("""{"id":"a","text":"House counters"}""")
        }.andReturn()
        assertEquals(200, res.response.status)
        assertEquals("""{"scores":{"a":0.91},"model":"jev-1.14.0"}""", res.response.contentAsString)
    }

    @Test
    fun disabledRankerIs503() {
        auth()
        whenever(ranker.enabled).thenReturn(false)
        val res = mvc.post("/api/v1/wire/rank") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = rankBody("""{"id":"a","text":"House counters"}""")
        }.andReturn()
        assertEquals(503, res.response.status)
    }

    @Test
    fun emptyCandidatesAre400() {
        auth()
        whenever(ranker.enabled).thenReturn(true)
        val res = mvc.post("/api/v1/wire/rank") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = """{"hookText":"hook","candidates":[]}"""
        }.andReturn()
        assertEquals(400, res.response.status)
    }

    @Test
    fun blankHookTextIs400() {
        auth()
        whenever(ranker.enabled).thenReturn(true)
        val res = mvc.post("/api/v1/wire/rank") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = """{"hookText":" ","candidates":[{"id":"a","text":"x"}]}"""
        }.andReturn()
        assertEquals(400, res.response.status)
    }

    @Test
    fun tooManyCandidatesIs400() {
        auth()
        whenever(ranker.enabled).thenReturn(true)
        val candidates = (1..25).joinToString(",") { """{"id":"c$it","text":"x"}""" }
        val res = mvc.post("/api/v1/wire/rank") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = """{"hookText":"hook","candidates":[$candidates]}"""
        }.andReturn()
        assertEquals(400, res.response.status)
    }

    @Test
    fun blankCandidateIdIs400() {
        auth()
        whenever(ranker.enabled).thenReturn(true)
        val res = mvc.post("/api/v1/wire/rank") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = rankBody("""{"id":" ","text":"x"}""")
        }.andReturn()
        assertEquals(400, res.response.status)
    }

    @Test
    fun longCandidateTextIs400() {
        auth()
        whenever(ranker.enabled).thenReturn(true)
        val longText = "x".repeat(501)
        val res = mvc.post("/api/v1/wire/rank") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = """{"hookText":"hook","candidates":[{"id":"a","text":"$longText"}]}"""
        }.andReturn()
        assertEquals(400, res.response.status)
    }

    @Test
    fun blankCandidateTextIs400() {
        auth()
        whenever(ranker.enabled).thenReturn(true)
        val res = mvc.post("/api/v1/wire/rank") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = rankBody("""{"id":"a","text":" "}""")
        }.andReturn()
        assertEquals(400, res.response.status)
    }
}
