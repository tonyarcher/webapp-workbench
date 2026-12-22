package sloan.web

import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.get
import sloan.persist.UserEntity
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals

private fun marketJwt(sub: String): Jwt = Jwt
    .withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", sub)
    .claim("aud", listOf("sloan"))
    .build()

class MarketControllerBranchTest : WebSliceTestBase() {
    private fun auth() {
        val id = UUID.randomUUID()
        whenever(decoder.decode(any())).thenReturn(marketJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(UserEntity(id = id, subject = "u1", username = "u1"))
    }

    private fun authedGet(path: String, params: Map<String, String> = emptyMap()) = mvc
        .get(path) {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
            params.forEach { (k, v) -> param(k, v) }
        }.andReturn()

    @Test
    fun barsRejectsEmptySymbol() {
        auth()
        val res = authedGet("/bars", mapOf("symbol" to "  ", "interval" to "1d", "from" to "1", "to" to "2"))
        assertEquals(HttpStatus.BAD_REQUEST.value(), res.response.status)
    }

    @Test
    fun barsMissingParamIs400() {
        auth()
        assertEquals(HttpStatus.BAD_REQUEST.value(), authedGet("/bars?symbol=AAPL").response.status)
    }

    @Test
    fun quoteMissingSymbolIs400() {
        auth()
        assertEquals(HttpStatus.BAD_REQUEST.value(), authedGet("/quote").response.status)
    }

    @Test
    fun searchBlankIs400() {
        auth()
        assertEquals(HttpStatus.BAD_REQUEST.value(), authedGet("/search", mapOf("q" to "   ")).response.status)
    }

    @Test
    fun barsHappyPath() {
        auth()
        val res =
            authedGet(
                "/bars",
                mapOf("symbol" to "AAPL", "interval" to "1d", "from" to "1", "to" to "9999999999999"),
            )
        assertEquals(200, res.response.status)
    }

    @Test
    fun searchHappyPath() {
        auth()
        val res = authedGet("/search", mapOf("q" to " tesla "))
        assertEquals(200, res.response.status)
    }
}
