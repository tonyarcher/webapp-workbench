package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class TimesUpIconsTest {
    @Test
    fun rendersAccentBackgroundWithWhiteGlyph() {
        val image = renderTimesUpIcon(64)
        assertEquals(64, image.width)
        assertEquals(64, image.height)
        assertEquals(0, image.getRGB(0, 0) ushr 24)
        val center = image.getRGB(32, 32)
        assertEquals(0xff2563eb.toInt(), center)
        var whitePixels = 0
        for (y in 0 until image.height) {
            for (x in 0 until image.width) {
                if (image.getRGB(x, y) == 0xffffffff.toInt()) whitePixels++
            }
        }
        assertTrue(whitePixels > 0)
    }

    @Test
    fun parsesSizesWithDefaultsAndRejectsBadValues() {
        assertEquals(listOf(192, 512), parseIconSizes(null))
        assertEquals(listOf(192, 512), parseIconSizes("  "))
        assertEquals(listOf(16, 32), parseIconSizes("16, 32"))
        assertFailsWith<IllegalArgumentException> { parseIconSizes("0") }
        assertFailsWith<IllegalArgumentException> { parseIconSizes("192,bad") }
    }

    @Test
    fun writesRequestedIconsIntoAppPublic() {
        val root = java.nio.file.Files.createTempDirectory("times-up-icons-").toFile().apply { deleteOnExit() }
        val written = makeTimesUpIcons(root, listOf(16))
        assertEquals(listOf(java.io.File(root, "apps/times-up/app/public/icon-16.png")), written)
        assertTrue(written.single().isFile)
    }
}
