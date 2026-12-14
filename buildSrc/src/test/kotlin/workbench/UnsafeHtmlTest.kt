package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class UnsafeHtmlNoteTest {
    private fun project(root: java.io.File, text: String): List<java.io.File> {
        val file = java.io.File(root, "apps/demo/src/a.ts")
        file.parentFile.mkdirs()
        file.writeText(text)
        return listOf(file)
    }

    @Test
    fun missingNoteIsReported() {
        val root = prePushTempDir()
        val files = project(root, "const x = unsafeHTML(svg)\n")
        assertEquals(listOf("apps/demo/src/a.ts" to 1), unsafeHtmlViolations(root, files))
    }

    @Test
    fun noteAboveReturnCounts() {
        val root = prePushTempDir()
        val files = project(
            root,
            "        // generated: svg is local output.\n" +
                "        return html`\n" +
                "            <div>\n" +
                "                \${unsafeHTML(svg)}\n",
        )
        assertEquals(emptyList(), unsafeHtmlViolations(root, files))
    }

    @Test
    fun targetBlankWithoutNoopenerIsReported() {
        val root = prePushTempDir()
        val files = project(root, "<a target=\"_blank\" href=x>go</a>\n")
        assertEquals(listOf("apps/demo/src/a.ts" to 1), targetBlankViolations(root, files))
    }

    @Test
    fun targetBlankWithNoopenerPasses() {
        val root = prePushTempDir()
        val files = project(root, "<a target=\"_blank\" rel=\"noopener noreferrer\" href=x>go</a>\n")
        assertEquals(emptyList(), targetBlankViolations(root, files))
    }

    @Test
    fun sanitizedNoteCounts() {
        val root = prePushTempDir()
        val files = project(root, "// sanitized: DOMPurify output\nconst x = unsafeHTML(clean)\n")
        assertEquals(emptyList(), unsafeHtmlViolations(root, files))
    }
}

class WarnScansTest {
    @Test
    fun tagNameMapAndImgAltSynthetic() {
        val root = prePushTempDir()
        val component = java.io.File(root, "apps/demo/src/widget.ts")
        component.parentFile.mkdirs()
        component.writeText("@customElement('demo-w') class DemoW {}\nconst img = \"<img src=x>\"\n")
        assertEquals(listOf("apps/demo/src/widget.ts"), tagNameMapMissing(root))
        assertEquals(listOf("apps/demo/src/widget.ts:2"), imgAltMissing(root))
    }

    @Test
    fun liveScansRun() {
        val root = findRepoRoot()
        tagNameMapMissing(root)
        imgAltMissing(root)
    }
}
