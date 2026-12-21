package siloapi.imports

import kotlin.test.Test
import kotlin.test.assertFailsWith

class TokenGuardTest {
    @Test
    fun `accepts configured token`() {
        TokenGuard.require("secret", "secret")
    }

    @Test
    fun `accepts any configured token for rotation`() {
        TokenGuard.require("new", "old,new")
    }

    @Test
    fun `rejects missing or wrong token`() {
        assertFailsWith<Exception> { TokenGuard.require(null, "secret") }
        assertFailsWith<Exception> { TokenGuard.require("bad", "secret") }
        assertFailsWith<Exception> { TokenGuard.require("x", "") }
    }
}
