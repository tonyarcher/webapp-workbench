package userapi.crypto

import com.nimbusds.jose.JWSAlgorithm
import com.nimbusds.jose.JWSHeader
import com.nimbusds.jose.crypto.ECDSASigner
import com.nimbusds.jwt.JWTClaimsSet
import com.nimbusds.jwt.SignedJWT
import userapi.accounts.OAuthStore
import java.text.ParseException
import java.time.Instant
import java.util.Date
import java.util.UUID

const val ACCESS_TTL_SEC: Int = 15 * 60
const val REFRESH_TTL_SEC: Int = 7 * 24 * 60 * 60
const val AUTH_CODE_TTL_SEC: Int = 10 * 60

/** What a verified access token asserts about its bearer. */
data class AccessClaims(val subject: String, val username: String, val clientId: String, val expiresAt: Instant)

/**
 * ECDSA (ES256) signer with an RSA grace period.
 *
 * New tokens are ES256 from the newest P-256 key; verifyAccessToken still
 * accepts RS256 tokens whose kid matches a stored RSA key, so a deploy does
 * not invalidate the access and refresh tokens minted before it. RSA rows stop
 * signing the moment the first EC key is stored and are dead weight once
 * refresh TTL plus clock skew has passed them.
 */
class JwtSigner(store: OAuthStore, private val issuer: String) {
    private val keys: SigningKeys = loadOrCreateSigningKeys(store)
    private val signer = ECDSASigner(keys.signing)

    fun kid(): String = keys.signing.keyID

    fun jwksJson(): String = keys.publicSet().toString()

    fun accessToken(userId: UUID, username: String, clientId: String, now: Instant): String =
        identityToken(userId, username, clientId, now)

    /**
     * MCP client token: a normal signed JWT the resource server already trusts,
     * plus the client id and write consent as claims. Revocation is bounded by
     * the 15-minute access-token lifetime; registration stays in user-api.
     */
    fun mcpToken(
        userId: UUID,
        username: String,
        audience: String,
        clientId: String,
        writes: Boolean,
        now: Instant,
    ): String {
        val claims = baseClaims(userId, username, audience, now)
            .claim("mcp_client_id", clientId)
            .claim("mcp_writes", writes)
            .build()
        val jwt = SignedJWT(JWSHeader.Builder(JWSAlgorithm.ES256).keyID(keys.signing.keyID).build(), claims)
        jwt.sign(signer)
        return jwt.serialize()
    }

    /**
     * The OIDC identity token.
     *
     * Same claims and same audience as the access token, and a separate
     * signature, because the two answer different questions: one says you may
     * call the API, the other says who you are. The openidConnect provider
     * will not complete a login without one, and it validates aud against the
     * client id and iss against the discovery issuer, so both are set to the
     * same values the access token carries.
     *
     * Nonce is echoed only when the authorization request carried one. OIDC
     * Core 3.1.3.7 requires the token to repeat it unchanged, and a client that
     * sent a nonce refuses a token without it, so a provider that drops the
     * parameter fails every conforming client. An empty nonce adds no claim, so
     * a client that sent none sees an id_token of exactly the shape it expects.
     */
    @Suppress("LongParameterList")
    fun identityToken(userId: UUID, username: String, clientId: String, now: Instant, nonce: String = ""): String {
        val claims = baseClaims(userId, username, clientId, now)
            .apply { if (nonce.isNotEmpty()) claim("nonce", nonce) }
            .build()
        val jwt = SignedJWT(JWSHeader.Builder(JWSAlgorithm.ES256).keyID(keys.signing.keyID).build(), claims)
        jwt.sign(signer)
        return jwt.serialize()
    }

    private fun baseClaims(userId: UUID, username: String, audience: String, now: Instant): JWTClaimsSet.Builder =
        JWTClaimsSet.Builder()
            .issuer(issuer)
            .subject(userId.toString())
            .audience(audience)
            .issueTime(Date.from(now))
            .expirationTime(Date.from(now.plusSeconds(ACCESS_TTL_SEC.toLong())))
            .jwtID(UUID.randomUUID().toString())
            .claim("preferred_username", username)
            .claim("name", username)

    /**
     * Verify one of our own access tokens, or null if it is not ours or stale.
     *
     * The audience is deliberately NOT checked. It holds the OAuth client id,
     * not this service, so requiring it to name user-api would reject every
     * legitimate token. What a resource server can actually assert is the
     * signature, our own issuer, and the expiry.
     *
     * The algorithm is pinned to ES256-or-RS256 by key lookup rather than taken
     * from the header alone, so a token asking for none or for HMAC finds no
     * verifier and is rejected instead of steered at a weaker check.
     */
    fun verifyAccessToken(token: String, now: Instant): AccessClaims? {
        val jwt = parseSigned(token) ?: return null
        val verifier = keys.verifierFor(jwt.header.algorithm, jwt.header.keyID) ?: return null
        if (!jwt.verify(verifier)) return null
        return claimsFrom(jwt, now)
    }

    private fun parseSigned(token: String): SignedJWT? = try {
        SignedJWT.parse(token)
    } catch (malformed: ParseException) {
        null
    }

    private fun claimsFrom(jwt: SignedJWT, now: Instant): AccessClaims? {
        val claims = jwt.jwtClaimsSet
        if (claims.issuer != issuer) return null
        if (!stillValid(claims.expirationTime, now)) return null
        val subject = claims.subject ?: return null
        val username = claims.getStringClaim("preferred_username") ?: return null
        val expiresAt = claims.expirationTime?.toInstant() ?: return null
        return AccessClaims(subject, username, claims.audience?.firstOrNull().orEmpty(), expiresAt)
    }

    private fun stillValid(expiry: Date?, now: Instant): Boolean = expiry != null && expiry.after(Date.from(now))
}
