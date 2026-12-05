package timesupapi.push
import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPrivateKeySpec
import java.time.Instant
import java.util.Base64

private const val JWT_TTL_SECONDS = 12 * 60 * 60L
private const val DER_SEQUENCE_TAG: Byte = 0x30
private const val DER_INTEGER_TAG: Byte = 0x02
private const val COORDINATE_LENGTH = 32
private const val BASE64_BLOCK_LENGTH = 4

/**
 * RFC 8292 VAPID Authorization header value: "WebPush <jwt>". The JWT is
 * signed ES256 with the deployment keypair; the signature is converted from
 * DER to JOSE raw r||s form.
 */
object VapidJwt {
    fun authorizationHeader(endpoint: String, vapid: VapidSettings, now: Instant = Instant.now()): String {
        val header = b64url("""{"typ":"JWT","alg":"ES256"}""".toByteArray())
        val payload = b64url(claimsJson(endpoint, vapid.subject, now).toByteArray())
        val signature = b64url(sign(header + "." + payload, vapid))
        return "WebPush " + header + "." + payload + "." + signature
    }

    internal fun claimsJson(endpoint: String, subject: String, now: Instant): String {
        val aud = endpointOrigin(endpoint)
        val exp = now.epochSecond + JWT_TTL_SECONDS
        return """{"aud":"$aud","exp":$exp,"sub":"$subject"}"""
    }

    internal fun endpointOrigin(endpoint: String): String {
        val uri = java.net.URI(endpoint)
        return uri.scheme + "://" + uri.authority
    }

    private fun sign(content: String, vapid: VapidSettings): ByteArray {
        val params = AlgorithmParameters.getInstance("EC").apply { init(ECGenParameterSpec("secp256r1")) }
        val ecParams = params.getParameterSpec(ECParameterSpec::class.java)
        val scalar = BigInteger(1, decodeBase64Url(vapid.privateKey))
        val privateKey = KeyFactory.getInstance("EC").generatePrivate(ECPrivateKeySpec(scalar, ecParams))
        val signer = Signature.getInstance("SHA256withECDSA")
        signer.initSign(privateKey)
        signer.update(content.toByteArray())
        return derToJose(signer.sign())
    }

    internal fun derToJose(der: ByteArray): ByteArray {
        var offset = 0
        require(der[offset++] == DER_SEQUENCE_TAG) { "bad DER sequence" }
        offset++ // DER length byte (signatures here are short, < 128)
        require(der[offset++] == DER_INTEGER_TAG) { "bad DER integer" }
        val rLength = der[offset++].toInt()
        val r = der.copyOfRange(offset, offset + rLength)
        offset += rLength
        require(der[offset++] == DER_INTEGER_TAG) { "bad DER integer" }
        val sLength = der[offset++].toInt()
        val s = der.copyOfRange(offset, offset + sLength)
        return paddedCoordinate(r) + paddedCoordinate(s)
    }

    private fun paddedCoordinate(part: ByteArray): ByteArray {
        val out = ByteArray(COORDINATE_LENGTH)
        val copyLength = minOf(COORDINATE_LENGTH, part.size)
        part.copyInto(out, COORDINATE_LENGTH - copyLength, part.size - copyLength, part.size)
        return out
    }

    private fun b64url(bytes: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
}

internal fun decodeBase64Url(value: String): ByteArray = Base64.getUrlDecoder().decode(
    value + "=".repeat((BASE64_BLOCK_LENGTH - value.length % BASE64_BLOCK_LENGTH) % BASE64_BLOCK_LENGTH),
)
