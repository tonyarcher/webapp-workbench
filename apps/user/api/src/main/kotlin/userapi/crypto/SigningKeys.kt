package userapi.crypto

import com.nimbusds.jose.JWSAlgorithm
import com.nimbusds.jose.JWSVerifier
import com.nimbusds.jose.crypto.ECDSAVerifier
import com.nimbusds.jose.crypto.RSASSAVerifier
import com.nimbusds.jose.jwk.Curve
import com.nimbusds.jose.jwk.ECKey
import com.nimbusds.jose.jwk.JWK
import com.nimbusds.jose.jwk.JWKSet
import com.nimbusds.jose.jwk.RSAKey
import com.nimbusds.jose.jwk.gen.ECKeyGenerator
import userapi.accounts.OAuthStore
import java.text.ParseException
import java.util.UUID

/**
 * The signing key plus every key that may still verify.
 *
 * [signing] is the newest stored P-256 key and the only key tokens are minted
 * with. The rest are the RSA (and older EC) rows kept so tokens minted before
 * the migration still verify until they expire.
 */
class SigningKeys(all: List<JWK>, val signing: ECKey) {
    private val byKid: Map<String?, JWK> = all.associateBy { it.keyID }

    /**
     * The verifier for a token header, or null when the header names an
     * algorithm this service never mints. The kid pins the key: a token asking
     * for "none" or HMAC finds no verifier here and is rejected before crypto.
     */
    fun verifierFor(algorithm: JWSAlgorithm, kid: String?): JWSVerifier? {
        if (kid == null) return null
        val key = byKid[kid]
        return when {
            algorithm == JWSAlgorithm.ES256 && key is ECKey -> ECDSAVerifier(key)
            algorithm == JWSAlgorithm.RS256 && key is RSAKey -> RSASSAVerifier(key)
            else -> null
        }
    }

    fun publicSet(): JWKSet = JWKSet(byKid.values.map { it.toPublicJWK() })
}

/**
 * The newest stored P-256 key, minting and storing one when migration has not
 * run yet. RSA rows are left untouched: they stop signing but keep verifying.
 */
fun loadOrCreateSigningKeys(store: OAuthStore): SigningKeys {
    val stored = store.loadSigningJwks().mapNotNull { parseJwk(it) }
    val current = stored.filterIsInstance<ECKey>().firstOrNull { it.curve == Curve.P_256 }
    if (current != null) return SigningKeys(stored, current)
    val created = ECKeyGenerator(Curve.P_256).keyID(UUID.randomUUID().toString()).generate()
    store.saveSigningJwk(created.keyID, created.toJSONString())
    return SigningKeys(stored + created, created)
}

private fun parseJwk(raw: String): JWK? = try {
    JWK.parse(raw)
} catch (malformed: ParseException) {
    null
}
