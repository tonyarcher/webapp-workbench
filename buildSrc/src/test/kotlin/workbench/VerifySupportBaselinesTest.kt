package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class OverfullFoldersTest {
    private fun makeFiles(root: java.io.File, folder: String, count: Int, suffix: String = ".ts"): List<java.io.File> {
        val directory = java.io.File(root, folder)
        directory.mkdirs()
        return (0 until count).map { index ->
            java.io.File(directory, "file$index$suffix").apply { writeText("") }
        }
    }

    @Test
    fun folderOverLimitIsReported() {
        val root = tempDir()
        val files = makeFiles(root, "apps/demo/src/feature", 11)
        assertEquals(
            listOf(java.io.File(root, "apps/demo/src/feature").absolutePath to 11),
            overfullFolders(root, files),
        )
    }

    @Test
    fun folderAtLimitPasses() {
        val root = tempDir()
        val files = makeFiles(root, "apps/demo/src/feature", 10)
        assertEquals(emptyList(), overfullFolders(root, files))
    }

    @Test
    fun cssFilesDoNotCount() {
        val root = tempDir()
        val files = makeFiles(root, "apps/demo/src/feature", 9)
        makeFiles(root, "apps/demo/src/feature", 5, ".css")
        assertEquals(emptyList(), overfullFolders(root, files))
    }

    @Test
    fun foldersOutsideCountedSegmentsAreIgnored() {
        val root = tempDir()
        val files = makeFiles(root, "apps/demo/other", 11)
        assertEquals(emptyList(), overfullFolders(root, files))
    }

    @Test
    fun generatedFoldersAreIgnored() {
        val root = tempDir()
        val files = makeFiles(root, "apps/demo/src/generated", 11)
        assertEquals(emptyList(), overfullFolders(root, files))
    }

    @Test
    fun scopedFileCountsEveryFileOnDisk() {
        val root = tempDir()
        val files = makeFiles(root, "apps/demo/src/feature", 11)
        assertEquals(
            listOf(java.io.File(root, "apps/demo/src/feature").absolutePath to 11),
            overfullFolders(root, files.take(1)),
        )
    }
}

class TestSleepViolationTest {
    private fun makeProject(root: java.io.File, files: Map<String, String>): List<java.io.File> =
        files.map { (relative, text) ->
            java.io.File(root, relative).apply {
                parentFile.mkdirs()
                writeText(text)
            }
        }

    @Test
    fun threadSleepInKotlinTestIsReported() {
        val root = tempDir()
        val files = makeProject(root, mapOf("apps/demo/api/src/test/kotlin/A.kt" to "Thread" + ".sleep(10)"))
        assertEquals(listOf("apps/demo/api/src/test/kotlin/A.kt" to 1), testSleepViolations(root, files))
    }

    @Test
    fun threadSleepInMainSourcePasses() {
        val root = tempDir()
        val files = makeProject(root, mapOf("apps/demo/api/src/main/kotlin/A.kt" to "Thread" + ".sleep(10)"))
        assertEquals(emptyList(), testSleepViolations(root, files))
    }

    @Test
    fun waitForTimeoutInE2eIsReported() {
        val root = tempDir()
        val files = makeProject(root, mapOf("apps/demo/e2e/a.spec.ts" to "await page.waitFor" + "Timeout(100)"))
        assertEquals(listOf("apps/demo/e2e/a.spec.ts" to 1), testSleepViolations(root, files))
    }

    @Test
    fun timeSleepInPythonTestIsReported() {
        val root = tempDir()
        val files = makeProject(root, mapOf("tools/demo_test.py" to "time" + ".sleep(1)"))
        assertEquals(listOf("tools/demo_test.py" to 1), testSleepViolations(root, files))
    }

    @Test
    fun cleanTestFilePasses() {
        val root = tempDir()
        val files = makeProject(root, mapOf("apps/demo/src/test/kotlin/A.kt" to "assertEquals(1, 1)"))
        assertEquals(emptyList(), testSleepViolations(root, files))
    }
}

class ReturnHtmlBaselineTest {
    private fun makeProject(
        root: java.io.File,
        baseline: Map<String, Int>,
        files: Map<String, String>,
    ): List<java.io.File> {
        val tools = java.io.File(root, "tools")
        tools.mkdirs()
        val entries = baseline.entries.joinToString(", ") { "\"${it.key}\": ${it.value}" }
        java.io.File(tools, "return_html_baseline.json").writeText("{$entries}")
        return files.map { (relative, text) ->
            java.io.File(root, relative).apply {
                parentFile.mkdirs()
                writeText(text)
            }
        }
    }

    private fun violations(root: java.io.File, files: List<java.io.File>): List<Triple<String, Int, Int>> =
        returnHtmlViolations(root, files, loadReturnHtmlBaseline(root))

    @Test
    fun fileAtBaselinePasses() {
        val root = tempDir()
        val files =
            makeProject(
                root,
                mapOf("apps/demo/src/a.ts" to 2),
                mapOf("apps/demo/src/a.ts" to "return html`x`; return html`y`;"),
            )
        assertEquals(emptyList(), violations(root, files))
    }

    @Test
    fun fileOverBaselineIsReported() {
        val root = tempDir()
        val files =
            makeProject(
                root,
                mapOf("apps/demo/src/a.ts" to 1),
                mapOf("apps/demo/src/a.ts" to "return html`x`; return html`y`;"),
            )
        assertEquals(listOf(Triple("apps/demo/src/a.ts", 2, 1)), violations(root, files))
    }

    @Test
    fun newFileStartsAtZero() {
        val root = tempDir()
        val files = makeProject(root, emptyMap(), mapOf("apps/demo/src/new.ts" to "return html`x`;"))
        assertEquals(listOf(Triple("apps/demo/src/new.ts", 1, 0)), violations(root, files))
    }

    @Test
    fun deletedFileBaselineEntryIsReported() {
        val root = tempDir()
        val files =
            makeProject(root, mapOf("apps/demo/src/gone.ts" to 2), mapOf("apps/demo/src/a.ts" to "const a = 1;"))
        assertEquals(listOf(Triple("apps/demo/src/gone.ts", 0, 2)), violations(root, files))
    }

    @Test
    fun staleBaselineAboveCountIsReported() {
        val root = tempDir()
        val files =
            makeProject(
                root,
                mapOf("apps/demo/src/a.ts" to 3),
                mapOf("apps/demo/src/a.ts" to "return html`x`; return html`y`;"),
            )
        assertEquals(listOf(Triple("apps/demo/src/a.ts", 2, 3)), violations(root, files))
    }

    @Test
    fun malformedBaselineRaises() {
        val root = tempDir()
        val tools = java.io.File(root, "tools")
        tools.mkdirs()
        val bad = java.io.File(tools, "return_html_baseline.json")
        bad.writeText("{\"apps/demo/src/a.ts\": \"two\"}")
        assertFailsWith<IllegalArgumentException> { loadReturnHtmlBaseline(root) }
        bad.writeText("[1, 2]")
        assertFailsWith<IllegalArgumentException> { loadReturnHtmlBaseline(root) }
        bad.writeText("{not json")
        assertFailsWith<IllegalArgumentException> { loadReturnHtmlBaseline(root) }
    }

    @Test
    fun trailingCommaAndFloatBaselinesRaise() {
        val root = tempDir()
        val tools = java.io.File(root, "tools")
        tools.mkdirs()
        val bad = java.io.File(tools, "return_html_baseline.json")
        bad.writeText("{\"apps/demo/src/a.ts\": 1,}")
        assertFailsWith<IllegalArgumentException> { loadReturnHtmlBaseline(root) }
        bad.writeText("{\"apps/demo/src/a.ts\": 1.0}")
        assertFailsWith<IllegalArgumentException> { loadReturnHtmlBaseline(root) }
    }

    @Test
    fun nonTsFilesDoNotCount() {
        val root = tempDir()
        val files = makeProject(root, emptyMap(), mapOf("apps/demo/src/a.css" to "return html`x`;"))
        assertEquals(emptyList(), violations(root, files))
    }

    @Test
    fun missingBaselineLoadsEmpty() {
        val root = tempDir()
        assertEquals(emptyMap(), loadReturnHtmlBaseline(root))
    }
}

class KotlinSystemOutBaselineTest {
    private fun makeProject(
        root: java.io.File,
        baseline: Map<String, Int>,
        files: Map<String, String>,
    ): List<java.io.File> {
        val tools = java.io.File(root, "tools")
        tools.mkdirs()
        val entries = baseline.entries.joinToString(", ") { "\"${it.key}\": ${it.value}" }
        java.io.File(tools, "kotlin_system_out_baseline.json").writeText("{$entries}")
        return files.map { (relative, text) ->
            java.io.File(root, relative).apply {
                parentFile.mkdirs()
                writeText(text)
            }
        }
    }

    private fun violations(root: java.io.File, files: List<java.io.File>): List<Triple<String, Int, Int>> =
        kotlinSystemOutViolations(root, files, loadKotlinSystemOutBaseline(root))

    @Test
    fun mainSourceAtBaselinePasses() {
        val root = tempDir()
        val files = makeProject(
            root,
            mapOf("apps/demo/api/src/main/kotlin/demo/A.kt" to 1),
            mapOf("apps/demo/api/src/main/kotlin/demo/A.kt" to "fun f() { System.err.println(\"x\") }"),
        )
        assertEquals(emptyList(), violations(root, files))
    }

    @Test
    fun newMainSourceUseIsReported() {
        val root = tempDir()
        val files = makeProject(
            root,
            emptyMap(),
            mapOf("apps/demo/api/src/main/kotlin/demo/A.kt" to "fun f() { System.out.println(\"x\") }"),
        )
        assertEquals(listOf(Triple("apps/demo/api/src/main/kotlin/demo/A.kt", 1, 0)), violations(root, files))
    }

    @Test
    fun barePrintlnIsReported() {
        val root = tempDir()
        val files = makeProject(
            root,
            emptyMap(),
            mapOf("apps/demo/api/src/main/kotlin/demo/A.kt" to "fun f() { println(\"x\") }"),
        )
        assertEquals(listOf(Triple("apps/demo/api/src/main/kotlin/demo/A.kt", 1, 0)), violations(root, files))
    }

    @Test
    fun jsonLogSinkIsIgnored() {
        val root = tempDir()
        val files = makeProject(
            root,
            emptyMap(),
            mapOf("apps/demo/api/src/main/kotlin/demo/log/JsonLog.kt" to "fun f() { println(\"x\") }"),
        )
        assertEquals(emptyList(), violations(root, files))
    }

    @Test
    fun testSourceIsIgnored() {
        val root = tempDir()
        val files = makeProject(
            root,
            emptyMap(),
            mapOf("apps/demo/api/src/test/kotlin/demo/A.kt" to "fun f() { System.out.println(\"x\") }"),
        )
        assertEquals(emptyList(), violations(root, files))
    }

    @Test
    fun nonKotlinFilesAreIgnored() {
        val root = tempDir()
        val files = makeProject(
            root,
            emptyMap(),
            mapOf("apps/demo/src/main/ts/a.ts" to "System.out.println(\"x\")"),
        )
        assertEquals(emptyList(), violations(root, files))
    }

    @Test
    fun staleBaselineEntryIsReported() {
        val root = tempDir()
        val files = makeProject(
            root,
            mapOf("apps/demo/api/src/main/kotlin/demo/Gone.kt" to 2),
            mapOf("apps/demo/api/src/main/kotlin/demo/A.kt" to "fun f() = 1"),
        )
        assertEquals(listOf(Triple("apps/demo/api/src/main/kotlin/demo/Gone.kt", 0, 2)), violations(root, files))
    }

    @Test
    fun missingBaselineLoadsEmpty() {
        val root = tempDir()
        assertEquals(emptyMap(), loadKotlinSystemOutBaseline(root))
    }
}
