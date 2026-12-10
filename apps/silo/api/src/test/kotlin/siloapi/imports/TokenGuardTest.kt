package siloapi.imports

import org.springframework.http.HttpStatus
import siloapi.web.ApiException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class TokenGuardTest {
    @Test
    fun blankConfiguredRejects503() {
        val err = assertFailsWith<ApiException> { TokenGuard.require("x", "") }
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, err.status)
    }

    @Test
    fun missingTokenRejects401() {
        assertEquals(
            HttpStatus.UNAUTHORIZED,
            assertFailsWith<ApiException> {
                TokenGuard.require(null, "sekret")
            }.status,
        )
        assertEquals(
            HttpStatus.UNAUTHORIZED,
            assertFailsWith<ApiException> {
                TokenGuard.require(" ", "sekret")
            }.status,
        )
    }

    @Test
    fun wrongTokenRejects401() {
        assertEquals(
            HttpStatus.UNAUTHORIZED,
            assertFailsWith<ApiException> {
                TokenGuard.require("nope", "sekret")
            }.status,
        )
    }

    @Test
    fun matchingTokenPasses() {
        TokenGuard.require("sekret", "sekret")
    }
}
