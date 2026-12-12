package eightballapi.web

import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.core.env.Environment
import org.springframework.security.oauth2.jwt.Jwt
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class SecurityConfigBranchTest {
    private fun jwtWithAud(audience: List<String>): Jwt = Jwt.withTokenValue("tok")
        .header("alg", "ES256")
        .claim("sub", "u1")
        .claim("aud", audience)
        .build()

    @Test
    fun matchingAudienceSucceeds() {
        assertTrue(!audienceValidator("eightball").validate(jwtWithAud(listOf("eightball"))).hasErrors())
    }

    @Test
    fun missingAudienceFails() {
        assertTrue(audienceValidator("eightball").validate(jwtWithAud(listOf("other"))).hasErrors())
    }

    @Test
    fun absentAudienceFails() {
        val bare = Jwt.withTokenValue("tok").header("alg", "ES256").claim("sub", "u1").build()
        assertTrue(audienceValidator("eightball").validate(bare).hasErrors())
    }

    private fun envWithProps(vararg pairs: Pair<String, String>): Environment {
        val env = mock<Environment>()
        val jwks = pairs.toMap()["OAUTH_JWKS_URI"] ?: "http://localhost:3004/oauth/jwks"
        val issuer = pairs.toMap()["OAUTH_ISSUER"] ?: "http://localhost/user-api"
        whenever(env.getRequiredProperty("OAUTH_JWKS_URI")).thenReturn(jwks)
        whenever(env.getRequiredProperty("OAUTH_ISSUER")).thenReturn(issuer)
        whenever(env.getProperty("EIGHTBALL_CLIENT_ID")).thenReturn(pairs.toMap()["EIGHTBALL_CLIENT_ID"])
        return env
    }

    @Test
    fun jwtDecoderBuilds() {
        val config = SecurityConfig(envWithProps())
        assertNotNull(config.jwtDecoder())
    }

    @Test
    fun jwtDecoderHonoursClientId() {
        val config = SecurityConfig(envWithProps("EIGHTBALL_CLIENT_ID" to "custom"))
        assertNotNull(config.jwtDecoder())
    }

    @Test
    fun jwksIndicatorBuilds() {
        val config = SecurityConfig(envWithProps())
        assertNotNull(config.jwksHealthIndicator())
    }
}
