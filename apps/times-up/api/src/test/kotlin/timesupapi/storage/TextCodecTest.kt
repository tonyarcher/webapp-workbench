package timesupapi.storage
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class TextCodecTest {
    private val text = "<p>hello</p> ".repeat(200)

    @Test
    fun roundTripsThroughGzip() {
        val encoded = GzipTextCodec.encode(text)
        assertTrue(GzipTextCodec.isGzip(encoded))
        assertTrue(encoded.size < text.length)
        assertEquals(text, GzipTextCodec.decode(encoded))
    }

    @Test
    fun plainPayloadIsNotCompressed() {
        val bytes = text.toByteArray(Charsets.UTF_8)
        assertFalse(GzipTextCodec.isGzip(bytes))
        assertEquals(text, GzipTextCodec.decode(bytes))
    }

    @Test
    fun gunzipLeavesPlainBytesAlone() {
        val bytes = "plain".toByteArray(Charsets.UTF_8)
        assertEquals("plain", GzipTextCodec.gunzip(bytes).toString(Charsets.UTF_8))
    }

    @Test
    fun emptyAndShortPayloadsAreSafe() {
        assertFalse(GzipTextCodec.isGzip(ByteArray(0)))
        assertFalse(GzipTextCodec.isGzip(byteArrayOf(0x1f)))
    }

    @Test
    fun mismatchedSecondMagicByteIsNotGzip() {
        assertFalse(GzipTextCodec.isGzip(byteArrayOf(0x1f, 0x00)))
    }

    @Test
    fun corruptGzipDecodesToNull() {
        val truncated = GzipTextCodec.encode(text).copyOfRange(0, 10)
        assertTrue(GzipTextCodec.isGzip(truncated))
        assertNull(GzipTextCodec.decode(truncated))
    }
}
