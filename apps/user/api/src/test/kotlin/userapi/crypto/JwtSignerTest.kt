package userapi.crypto

import com.nimbusds.jose.JWSAlgorithm
import com.nimbusds.jose.JWSHeader
import com.nimbusds.jose.crypto.MACSigner
import com.nimbusds.jose.crypto.RSASSASigner
import com.nimbusds.jose.jwk.JWKSet
import com.nimbusds.jose.jwk.RSAKey
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator
import com.nimbusds.jwt.JWTClaimsSet
import com.nimbusds.jwt.PlainJWT
import com.nimbusds.jwt.SignedJWT
import userapi.http.FakeOAuthStore
import java.time.Instant
import java.util.Date
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * ES256-by-default with an RS256 grace period: new tokens sign P-256, tokens
 * minted by the pre-migration RSA key still verify, and anything else does not.
 */
class JwtSignerTest {
    private val now: Instant = Instant.parse("2026-10-01T12:00:00Z")
    private val userId: UUID = UUID.fromString("22222222-2222-2222-2222-222222222222")
    private val issuer: String = "http://localhost/user-api"

    @Test
    fun `new tokens are ES256 and verify against the published key`() {
        val signer = JwtSigner(FakeOAuthStore(), issuer)
        val token = signer.accessToken(userId, "tony", "gitea", now)
        val parsed = SignedJWT.parse(token)
        assertEquals(JWSAlgorithm.ES256, parsed.header.algorithm)
        assertEquals(signer.kid(), parsed.header.keyID)
        val claims = signer.verifyAccessToken(token, now)
        assertNotNull(claims, "a fresh token must verify")
        assertEquals(userId.toString(), claims.subject)
        assertEquals("tony", claims.username)
        assertEquals("gitea", claims.clientId)
        val types = JWKSet.parse(signer.jwksJson()).keys.map { it.keyType.value }
        assertTrue("EC" in types, "the signing key is published")
    }

    @Test
    fun `a pre-migration RS256 token still verifies and the JWKS carries both keys`() {
        val store = FakeOAuthStore()
        val rsa = RSAKeyGenerator(2048).keyID("legacy-rsa").generate()
        store.saveSigningJwk(rsa.keyID, rsa.toJSONString())
        val signer = JwtSigner(store, issuer)
        val legacy = legacyRsToken(rsa, now)
        val claims = signer.verifyAccessToken(legacy, now)
        assertNotNull(claims, "tokens minted before the migration must survive it")
        assertEquals("gitea", claims.clientId)
        val types = JWKSet.parse(signer.jwksJson()).keys.map { it.keyType.value }
        assertTrue("EC" in types && "RSA" in types, "grace period publishes both keys")
    }

    @Test
    fun `a token from an unknown key is rejected`() {
        val signer = JwtSigner(FakeOAuthStore(), issuer)
        val stranger = JwtSigner(FakeOAuthStore(), issuer)
        val token = stranger.accessToken(userId, "tony", "gitea", now)
        assertNull(signer.verifyAccessToken(token, now), "an unknown kid must not verify")
    }

    @Test
    fun `none and HMAC algorithms are rejected before crypto`() {
        val signer = JwtSigner(FakeOAuthStore(), issuer)
        val claims = JWTClaimsSet.Builder()
            .issuer(issuer)
            .subject(userId.toString())
            .audience("gitea")
            .expirationTime(Date.from(now.plusSeconds(900)))
            .claim("preferred_username", "tony")
            .build()
        val unsigned = PlainJWT(claims).serialize()
        assertNull(signer.verifyAccessToken(unsigned, now), "alg none must not verify")
        val hmac = SignedJWT(JWSHeader.Builder(JWSAlgorithm.HS256).keyID("hmac-key").build(), claims)
        hmac.sign(MACSigner("0123456789abcdef0123456789abcdef"))
        assertNull(signer.verifyAccessToken(hmac.serialize(), now), "HMAC must find no verifier here")
    }

    @Test
    fun `an expired token is rejected`() {
        val signer = JwtSigner(FakeOAuthStore(), issuer)
        val stale = signer.accessToken(userId, "tony", "gitea", now.minusSeconds(4000))
        assertNull(signer.verifyAccessToken(stale, now), "expiry still applies after migration")
    }

    /** A token shaped exactly like the pre-migration RS256 signer minted. */
    private fun legacyRsToken(rsa: RSAKey, issuedAt: Instant): String {
        val claims = JWTClaimsSet.Builder()
            .issuer(issuer)
            .subject(userId.toString())
            .audience("gitea")
            .issueTime(Date.from(issuedAt))
            .expirationTime(Date.from(issuedAt.plusSeconds(ACCESS_TTL_SEC.toLong())))
            .jwtID(UUID.randomUUID().toString())
            .claim("preferred_username", "tony")
            .claim("name", "tony")
            .build()
        val jwt = SignedJWT(JWSHeader.Builder(JWSAlgorithm.RS256).keyID(rsa.keyID).build(), claims)
        jwt.sign(RSASSASigner(rsa))
        return jwt.serialize()
    }
}
