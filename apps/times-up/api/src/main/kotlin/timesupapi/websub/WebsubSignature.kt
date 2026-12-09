package timesupapi.websub

import java.security.MessageDigest
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

private const val HMAC_ALGORITHM = "HmacSHA256"
private const val SIGNATURE_PREFIX = "sha256="

/** Hex HMAC-SHA256 of the raw push body under the subscription secret. */
internal fun websubHmacHex(secret: String, body: ByteArray): String {
    val mac = Mac.getInstance(HMAC_ALGORITHM)
    mac.init(SecretKeySpec(secret.toByteArray(Charsets.UTF_8), HMAC_ALGORITHM))
    return mac.doFinal(body).joinToString("") { "%02x".format(it) }
}

/** Constant-time compare of the hub signature header against the expected HMAC. */
internal fun validHubSignature(secret: String, body: ByteArray, header: String?): Boolean {
    if (header == null || !header.startsWith(SIGNATURE_PREFIX)) return false
    val expected = websubHmacHex(secret, body).toByteArray(Charsets.UTF_8)
    val actual = header.removePrefix(SIGNATURE_PREFIX).toByteArray(Charsets.UTF_8)
    return MessageDigest.isEqual(expected, actual)
}
