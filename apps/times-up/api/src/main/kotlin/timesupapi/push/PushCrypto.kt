package timesupapi.push
import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.SecureRandom
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

private const val SALT_LENGTH = 16
private const val RECORD_SIZE = 4096
private const val PUBLIC_KEY_LENGTH = 65
private const val COORDINATE_LENGTH = 32
private const val SHA_256_LENGTH = 32
private const val CEK_LENGTH = 16
private const val NONCE_LENGTH = 12
private const val GCM_TAG_BITS = 128
private const val FINAL_RECORD = 2
private const val UNCOMPRESSED_PREFIX: Byte = 4

/**
 * RFC 8291 aes128gcm encryption. The previous library sender derived keys
 * with the legacy draft label "WebPush: info" instead of RFC 8291's
 * "WebPushInfo", so browsers derived different keys and dropped messages.
 */
object PushCrypto {
    fun encrypt(payload: ByteArray, clientPublic: ByteArray, authSecret: ByteArray): ByteArray {
        val ephemeral = ephemeralKeyPair()
        val shared = sharedSecret(ephemeral, clientPublic)
        val salt = ByteArray(SALT_LENGTH).also { SecureRandom().nextBytes(it) }
        val serverPublic = publicBytes(ephemeral)
        val ikm = Hkdf.derive(authSecret, shared, webPushInfo(clientPublic, serverPublic), SHA_256_LENGTH)
        val cek = Hkdf.derive(salt, ikm, "Content-Encoding: aes128gcm".toByteArray() + 0.toByte(), CEK_LENGTH)
        val nonce = Hkdf.derive(salt, ikm, "Content-Encoding: nonce".toByteArray() + 0.toByte(), NONCE_LENGTH)
        val ciphertext = aesGcmEncrypt(cek, nonce, payload + FINAL_RECORD.toByte())
        // RFC 8188 header: salt || rs || idlen || keyid (server public key).
        return salt + recordSizeBytes() + byteArrayOf(serverPublic.size.toByte()) + serverPublic + ciphertext
    }

    internal fun publicBytes(pair: KeyPair): ByteArray {
        val pub = pair.public as ECPublicKey
        return byteArrayOf(UNCOMPRESSED_PREFIX) + padded32(pub.w.affineX) + padded32(pub.w.affineY)
    }

    internal fun padded32(value: BigInteger): ByteArray {
        val bytes = value.toByteArray()
        val out = ByteArray(COORDINATE_LENGTH)
        val copyLength = minOf(COORDINATE_LENGTH, bytes.size)
        bytes.copyInto(out, COORDINATE_LENGTH - copyLength, bytes.size - copyLength, bytes.size)
        return out
    }

    private fun ephemeralKeyPair(): KeyPair = KeyPairGenerator.getInstance("EC").apply {
        initialize(ECGenParameterSpec("secp256r1"), SecureRandom())
    }.generateKeyPair()

    private fun sharedSecret(ephemeral: KeyPair, clientPublic: ByteArray): ByteArray {
        require(clientPublic.size == PUBLIC_KEY_LENGTH && clientPublic[0] == UNCOMPRESSED_PREFIX) {
            "bad client public key"
        }
        val params = AlgorithmParameters.getInstance("EC").apply { init(ECGenParameterSpec("secp256r1")) }
        val ecParams = params.getParameterSpec(ECParameterSpec::class.java)
        val point = ECPoint(
            BigInteger(1, clientPublic.copyOfRange(1, 1 + COORDINATE_LENGTH)),
            BigInteger(1, clientPublic.copyOfRange(1 + COORDINATE_LENGTH, PUBLIC_KEY_LENGTH)),
        )
        val clientKey = KeyFactory.getInstance("EC").generatePublic(ECPublicKeySpec(point, ecParams))
        val agreement = KeyAgreement.getInstance("ECDH")
        agreement.init(ephemeral.private)
        agreement.doPhase(clientKey, true)
        return normalizeSharedSecret(agreement.generateSecret())
    }

    private fun normalizeSharedSecret(secret: ByteArray): ByteArray {
        val out = ByteArray(COORDINATE_LENGTH)
        val copyLength = minOf(COORDINATE_LENGTH, secret.size)
        secret.copyInto(out, COORDINATE_LENGTH - copyLength, secret.size - copyLength, secret.size)
        return out
    }

    private fun webPushInfo(clientPublic: ByteArray, serverPublic: ByteArray): ByteArray =
        "WebPushInfo".toByteArray() + 0.toByte() + clientPublic + serverPublic

    private fun recordSizeBytes(): ByteArray = java.nio.ByteBuffer.allocate(Int.SIZE_BYTES).putInt(RECORD_SIZE).array()

    private fun aesGcmEncrypt(key: ByteArray, nonce: ByteArray, plaintext: ByteArray): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(GCM_TAG_BITS, nonce))
        return cipher.doFinal(plaintext)
    }
}
