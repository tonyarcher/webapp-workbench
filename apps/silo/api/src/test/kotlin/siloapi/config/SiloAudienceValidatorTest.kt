package siloapi.config

import org.springframework.security.oauth2.jwt.Jwt
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertTrue

class SiloAudienceValidatorTest {
    private fun jwtWithAud(aud: List<String>): Jwt = Jwt.withTokenValue("tok")
        .header("alg", "ES256")
        .subject("u1")
        .audience(aud)
        .expiresAt(Instant.now().plusSeconds(60))
        .build()

    @Test
    fun eightballAudienceAcceptedOnlyAsLegacy() {
        val token = jwtWithAud(listOf("eightball"))
        assertTrue(audienceValidator("silo").validate(token).hasErrors())
        assertTrue(!audienceValidator("silo", "eightball").validate(token).hasErrors())
    }

    @Test
    fun siloAudienceAlwaysAcceptedAndOthersRejected() {
        assertTrue(!audienceValidator("silo", "eightball").validate(jwtWithAud(listOf("silo"))).hasErrors())
        assertTrue(audienceValidator("silo", "eightball").validate(jwtWithAud(listOf("other"))).hasErrors())
    }
}
