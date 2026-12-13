package siloapi.interests

import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.security.authentication.TestingAuthenticationToken
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.security.oauth2.jwt.Jwt
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken as JwtAuthToken

class CurrentUserTest {
    private val userId = "11111111-1111-1111-1111-111111111111"

    @AfterEach
    fun clear() {
        SecurityContextHolder.clearContext()
    }

    @Test
    fun `returns uuid subject from jwt authentication`() {
        setJwt(subject = userId)
        assertEquals(java.util.UUID.fromString(userId), CurrentUser.requireId())
    }

    @Test
    fun `rejects missing authentication`() {
        SecurityContextHolder.clearContext()
        assertFailsWith<siloapi.web.ApiException> { CurrentUser.requireId() }
    }

    @Test
    fun `rejects non jwt authentication`() {
        SecurityContextHolder.getContext().authentication = TestingAuthenticationToken("user", null)
        assertFailsWith<siloapi.web.ApiException> { CurrentUser.requireId() }
    }

    @Test
    fun `rejects blank jwt subject`() {
        setJwt(subject = " ")
        assertFailsWith<siloapi.web.ApiException> { CurrentUser.requireId() }
    }

    @Test
    fun `rejects non uuid jwt subject`() {
        setJwt(subject = "not-a-uuid")
        assertFailsWith<siloapi.web.ApiException> { CurrentUser.requireId() }
    }

    private fun setJwt(subject: String?) {
        val builder = Jwt.withTokenValue("token").header("alg", "ES256").claim("scope", "test")
        if (subject != null) builder.subject(subject)
        val jwt = builder.build()
        SecurityContextHolder.getContext().authentication = JwtAuthToken(jwt)
    }

    @Test
    fun `rejects jwt without subject`() {
        setJwt(subject = null)
        assertFailsWith<siloapi.web.ApiException> { CurrentUser.requireId() }
    }
}
