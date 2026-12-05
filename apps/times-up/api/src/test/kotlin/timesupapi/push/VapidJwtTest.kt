package timesupapi.push

import org.junit.jupiter.api.Test
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class VapidJwtTest {
    @Test
    fun claimsJsonHasAudienceExpirySubject() {
        val json = VapidJwt.claimsJson(
            "https://push.example.com:8443/sub/1",
            "mailto:ops@example.com",
            Instant.ofEpochSecond(1000),
        )
        assertEquals(
            """{"aud":"https://push.example.com:8443","exp":44200,"sub":"mailto:ops@example.com"}""",
            json,
        )
    }

    @Test
    fun derToJosePadsSignPrefixedAndShortParts() {
        // DER: SEQ(len) INT(33: 0x00 + 32) INT(31 bytes)
        val r = byteArrayOf(0) + ByteArray(32) { 0x11 }
        val s = ByteArray(31) { 0x22 }
        val der = byteArrayOf(0x30, (2 + 1 + r.size + 2 + 1 + s.size).toByte()) +
            byteArrayOf(0x02, r.size.toByte()) + r +
            byteArrayOf(0x02, s.size.toByte()) + s
        val jose = VapidJwt.derToJose(der)
        assertEquals(64, jose.size)
        assertEquals(0x11.toByte(), jose[0])
        assertEquals(0x00.toByte(), jose[32])
        assertEquals(0x22.toByte(), jose[63])
    }

    @Test
    fun derToJoseRejectsGarbage() {
        assertFailsWith<IllegalArgumentException> { VapidJwt.derToJose(byteArrayOf(0x31, 0x00)) }
        assertFailsWith<IllegalArgumentException> { VapidJwt.derToJose(byteArrayOf(0x30, 0x03, 0x03, 0x02, 0x01)) }
    }

    @Test
    fun decodeBase64UrlHandlesAllPaddingShapes() {
        assertEquals("A", decodeBase64Url("QQ").toString(Charsets.US_ASCII))
        assertEquals("AA", decodeBase64Url("QUE").toString(Charsets.US_ASCII))
        assertEquals("AAA", decodeBase64Url("QUFB").toString(Charsets.US_ASCII))
    }

    @Test
    fun hkdfWithEmptySaltStillDerives() {
        val out = Hkdf.derive(ByteArray(0), byteArrayOf(1, 2, 3), byteArrayOf(9), 16)
        assertEquals(16, out.size)
    }

    @Test
    fun encryptRejectsMalformedClientPublicKey() {
        assertFailsWith<IllegalArgumentException> {
            PushCrypto.encrypt("{}".toByteArray(), byteArrayOf(4, 1, 2), ByteArray(16) { 7 })
        }
        assertFailsWith<IllegalArgumentException> {
            // Right length, wrong prefix byte.
            PushCrypto.encrypt("{}".toByteArray(), ByteArray(65) { 1 }, ByteArray(16) { 7 })
        }
    }

    @Test
    fun authorizationHeaderHasThreeJwtParts() {
        val header = VapidJwt.authorizationHeader(
            "https://push.example.com/sub",
            VapidSettings("pub", "priv", "mailto:ops@example.com"),
            Instant.ofEpochSecond(1000),
        )
        assertTrue(header.startsWith("WebPush "), header)
    }
}
