package timesupapi.push
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

private const val SHA_256_LENGTH = 32

/** HKDF-SHA256 (RFC 5869) extract+expand used by RFC 8291 key derivation. */
object Hkdf {
    fun derive(salt: ByteArray, ikm: ByteArray, info: ByteArray, length: Int): ByteArray {
        val prk = hmac(salt, ikm)
        var out = ByteArray(0)
        var previous = ByteArray(0)
        var counter = 1
        while (out.size < length) {
            previous = hmac(prk, previous + info + counter.toByte())
            out += previous
            counter++
        }
        return out.copyOf(length)
    }

    private fun hmac(key: ByteArray, data: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(if (key.isEmpty()) ByteArray(SHA_256_LENGTH) else key, "HmacSHA256"))
        return mac.doFinal(data)
    }
}
