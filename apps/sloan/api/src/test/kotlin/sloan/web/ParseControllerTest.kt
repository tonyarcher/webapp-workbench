package sloan.web

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.post
import sloan.parse.ParsedOrder
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ParseControllerTest : WebSliceTestBase() {
    private fun auth() {
        val uid = UUID.randomUUID()
        whenever(decoder.decode(any())).thenReturn(
            Jwt.withTokenValue("tok")
                .header("alg", "RS256")
                .claim("sub", "u1")
                .claim("preferred_username", "u1")
                .claim("aud", listOf("sloan"))
                .build(),
        )
        stubUser(users, "u1", uid)
    }

    private fun postParse(text: String): String = postParseRaw("""{"text":"$text"}""")

    private fun postParseRaw(payload: String) = mvc.post("/orders/parse") {
        header("X-Api-Version", "1")
        header("Authorization", "Bearer t")
        contentType = MediaType.APPLICATION_JSON
        content = payload
    }.andReturn().response.contentAsString

    @Test
    fun disabledProviderReturnsCodeOnly() {
        auth()
        whenever(aiConfig.provider).thenReturn("")
        whenever(aiConfig.decisionApiKey).thenReturn("")
        whenever(aiConfig.maxInputChars).thenReturn(8_000)

        val res = mvc.post("/orders/parse") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = """{"text":"buy 10 AAPL"}"""
        }.andReturn()

        assertEquals(200, res.response.status)
        assertTrue(res.response.contentAsString.contains(""""method":"code""""))
        assertTrue(res.response.contentAsString.contains("\"intent\":false"))
        assertTrue(res.response.contentAsString.contains(""""symbol":"AAPL""""))
        verify(quotas, never()).consume(any(), any(), any())
        verify(orderParser, never()).parse(any())
    }

    @Test
    fun decisionPathConsumesQuotaAndReturnsModelParse() {
        auth()
        whenever(aiConfig.provider).thenReturn("decision")
        whenever(aiConfig.decisionApiKey).thenReturn("k")
        whenever(aiConfig.maxInputChars).thenReturn(8_000)
        whenever(orderParser.parse(any())).thenReturn(ParsedOrder(true, "buy", "AAPL", 10, "model"))

        assertTrue(postParse("buy 10 AAPL").contains(""""method":"model""""))
        verify(quotas).consume(any(), any(), any())
    }

    @Test
    fun decisionKeyMissingFallsBackWithoutQuota() {
        auth()
        whenever(aiConfig.provider).thenReturn("decision")
        whenever(aiConfig.decisionApiKey).thenReturn("")
        whenever(aiConfig.maxInputChars).thenReturn(8_000)

        assertTrue(postParse("buy 10 AAPL").contains(""""method":"code""""))
        verify(quotas, never()).consume(any(), any(), any())
    }

    @Test
    fun providerFailureFallsBackToCode() {
        auth()
        whenever(aiConfig.provider).thenReturn("decision")
        whenever(aiConfig.decisionApiKey).thenReturn("k")
        whenever(aiConfig.maxInputChars).thenReturn(8_000)
        whenever(orderParser.parse(any())).thenAnswer { throw sloan.ai.AiException("down") }

        assertTrue(postParse("buy 10 AAPL").contains(""""method":"code""""))
    }

    @Test
    fun blankTextIs400() {
        auth()
        whenever(aiConfig.maxInputChars).thenReturn(8_000)
        val res = mvc.post("/orders/parse") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = """{"text":"  "}"""
        }.andReturn()
        assertEquals(HttpStatus.BAD_REQUEST.value(), res.response.status)
    }

    @Test
    fun overlongTextIs413() {
        auth()
        whenever(aiConfig.maxInputChars).thenReturn(10)
        val res = mvc.post("/orders/parse") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            contentType = MediaType.APPLICATION_JSON
            content = """{"text":"buy 10 AAPL today please"}"""
        }.andReturn()
        assertEquals(413, res.response.status)
    }

    @Test
    fun missingJwtIs401() {
        val res = mvc.post("/orders/parse") {
            header("X-Api-Version", "1")
            contentType = MediaType.APPLICATION_JSON
            content = """{"text":"buy 10 AAPL"}"""
        }.andReturn()
        assertEquals(HttpStatus.UNAUTHORIZED.value(), res.response.status)
    }
}
