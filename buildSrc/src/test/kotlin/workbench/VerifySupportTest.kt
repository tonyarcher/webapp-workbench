package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class StripJsoncTest {
    private fun stripped(text: String): String = stripJsonc(text)

    @Test
    fun lineCommentIsBlanked() {
        val out = stripped("{\n    // note\n    \"a\": 1\n}\n")
        assertTrue(out.contains("\"a\": 1"))
        assertEquals(emptyList(), lintErrors(out))
    }

    @Test
    fun endOfLineCommentIsBlanked() {
        val out = stripped("{\n    \"a\": 1 // why\n}\n")
        assertEquals(emptyList(), lintErrors(out))
    }

    @Test
    fun blockCommentIsBlanked() {
        val out = stripped("{\n    /* note */\n    \"a\": 1\n}\n")
        assertEquals(emptyList(), lintErrors(out))
    }

    @Test
    fun multiLineBlockDoesNotShiftLines() {
        val fixture = "{\n    /* note\n       over lines */\n    \"a\": 1,\n}\n"
        val out = stripped(fixture)
        assertEquals(5, out.count { it == '\n' })
        assertEquals(fixture.split("\n")[3], out.split("\n")[3])
        assertEquals(1, lintErrors(out).size)
    }

    @Test
    fun globEndingInStarSlashSurvives() {
        val out = stripped("{\n    \"ignorePatterns\": [\"**/node_modules/**\"]\n}\n")
        assertTrue(out.contains("\"**/node_modules/**\""))
        assertEquals(emptyList(), lintErrors(out))
    }

    @Test
    fun globBeforeARealBlockComment() {
        val out = stripped("{\n    \"a\": [\"**/x/**\"],\n    /* note */\n    \"b\": 1\n}\n")
        assertTrue(out.contains("\"**/x/**\""))
        assertEquals(emptyList(), lintErrors(out))
    }

    @Test
    fun urlInAStringSurvives() {
        val out = stripped("{\n    \"a\": \"https://example.com/x\"\n}\n")
        assertTrue(out.contains("https://example.com/x"))
        assertEquals(emptyList(), lintErrors(out))
    }

    @Test
    fun commentMarkersInsideAStringSurvive() {
        val out = stripped("{\n    \"a\": \"// not a comment\",\n    \"b\": \"/* nor this */\"\n}\n")
        assertTrue(out.contains("// not a comment"))
        assertTrue(out.contains("/* nor this */"))
        assertEquals(emptyList(), lintErrors(out))
    }

    @Test
    fun escapedQuoteDoesNotEndTheStringEarly() {
        val out = stripped("{\n    \"a\": \"he said \\\"// hi\\\"\"\n}\n")
        assertEquals(emptyList(), lintErrors(out))
    }

    @Test
    fun escapedBackslashDoesNotEscapeTheClosingQuote() {
        val out = stripped("{\n    \"a\": \"back\\\\ // still in string\"\n}\n")
        assertEquals(emptyList(), lintErrors(out))
    }

    @Test
    fun unterminatedStringFailsLoudly() {
        val out = stripped("{\n    \"a\": \"never closed\n}\n")
        assertEquals(1, lintErrors(out).size)
    }

    @Test
    fun outputLengthEqualsInputLength() {
        val texts = listOf(
            "{\n    // note\n    \"a\": 1\n}\n",
            "{\n    \"a\": \"**/node_modules/**\"\n}\n",
            "{\n    /* one\n       two */\n    \"a\": 1\n}\n",
        )
        texts.forEach { text -> assertEquals(text.length, stripped(text).length) }
    }

    @Test
    fun newlinesArePreserved() {
        val text = "{\n    /* one\n       two\n       three */\n    \"a\": 1\n}\n"
        assertEquals(6, text.count { it == '\n' })
        assertEquals(6, stripped(text).count { it == '\n' })
    }

    @Test
    fun blockCommentAtEndOfFileWithoutNewline() {
        val out = stripped("{\n    \"a\": 1\n} /* trailing */")
        assertEquals(emptyList(), lintErrors(out))
    }

    private fun lintErrors(strippedText: String): List<Pair<String, String>> {
        val dir = tempDir()
        val target = java.io.File(dir, ".oxlintrc.json")
        target.writeText(strippedText)
        return lintConfigErrors(dir, listOf(target))
    }
}

internal fun tempDir(): java.io.File = java.io.File.createTempFile("verify-test-", "").apply {
    delete()
    mkdirs()
    deleteOnExit()
}

class LintConfigErrorsTest {
    private fun call(text: String): List<Pair<String, String>> {
        val dir = tempDir()
        val target = java.io.File(dir, ".oxlintrc.json")
        target.writeText(text)
        return lintConfigErrors(dir, listOf(target))
    }

    @Test
    fun validConfigIsAccepted() {
        assertEquals(emptyList(), call("{\n    \"plugins\": [\"typescript\"]\n}\n"))
    }

    @Test
    fun trailingCommaIsRejected() {
        val errors = call("{\n    \"plugins\": [\"typescript\"],\n}\n")
        assertEquals(1, errors.size)
    }

    @Test
    fun unclosedBraceIsRejected() {
        assertEquals(1, call("{\n    \"plugins\": [\"typescript\"]\n").size)
    }

    @Test
    fun unquotedKeyIsRejected() {
        assertEquals(1, call("{\n    plugins: [\"typescript\"]\n}\n").size)
    }

    @Test
    fun unrelatedJsonIsNotChecked() {
        val dir = tempDir()
        val other = java.io.File(dir, "tsconfig.json")
        other.writeText("{ broken")
        assertEquals(emptyList(), lintConfigErrors(dir, listOf(other)))
    }

    @Test
    fun everyRealOxlintConfigInTheRepoParses() {
        // Repo root: walk up from the buildSrc working directory to apps.json.
        var dir: java.io.File? = java.io.File(System.getProperty("user.dir")).absoluteFile
        var root: java.io.File? = null
        while (dir != null) {
            if (java.io.File(dir, "apps.json").isFile && java.io.File(dir, ".oxlintrc.json").isFile) {
                root = dir
                break
            }
            dir = dir.parentFile
        }
        assertTrue(root != null, "repo root not found from user.dir")
        val errors = lintConfigErrors(root!!, collectFiles(root))
        assertEquals(emptyList(), errors, "repo configs must parse: $errors")
    }
}

class ChangedFilesTest {
    private fun git(root: java.io.File, vararg args: String) {
        val process = ProcessBuilder(listOf("git") + args.toList())
            .directory(root)
            .redirectErrorStream(true)
            .start()
        val out = process.inputStream.readBytes().decodeToString()
        check(process.waitFor() == 0) { "git ${args.joinToString(" ")} failed: $out" }
    }

    @Test
    fun collectsWorkingTreeChanges() {
        val root = tempDir()
        git(root, "init", "-q")
        git(root, "config", "user.email", "test@example.com")
        git(root, "config", "user.name", "Test")
        val tracked = java.io.File(root, "apps/demo/src/a.ts")
        val deleted = java.io.File(root, "tools/old.py")
        tracked.parentFile.mkdirs()
        tracked.writeText("old")
        deleted.parentFile.mkdirs()
        deleted.writeText("old")
        java.io.File(root, ".gitignore").writeText("ignored.py\n")
        git(root, "add", ".")
        git(root, "commit", "-qm", "seed")
        tracked.writeText("new")
        deleted.delete()
        java.io.File(root, "apps/demo/src/new.ts").writeText("new")
        java.io.File(root, "ignored.py").writeText("ignored")

        val changed = changedFiles(root, VERIFY_SKIP_DIRS, emptyMap())
            .map { it.relativeTo(root.canonicalFile).invariantSeparatorsPath }
            .toSet()
        assertEquals(setOf("apps/demo/src/a.ts", "apps/demo/src/new.ts"), changed)
    }

    @Test
    fun readsExplicitFileList() {
        val root = tempDir()
        val tracked = java.io.File(root, "apps/demo/src/a.ts")
        tracked.parentFile.mkdirs()
        tracked.writeText("x")
        val listed = java.io.File(root, "changed.json")
        listed.writeText("[\"apps/demo/src/a.ts\", \"apps/demo/src/missing.ts\"]")

        val changed = changedFiles(
            root,
            VERIFY_SKIP_DIRS,
            mapOf("VERIFY_CHANGED_FILES_FILE" to listed.absolutePath),
        )
        assertEquals(listOf(tracked.canonicalFile), changed)
    }

    @Test
    fun malformedExplicitListFailsClosed() {
        val root = tempDir()
        java.io.File(root, "apps/demo/src/a.ts").apply {
            parentFile.mkdirs()
            writeText("x")
        }
        val changed = changedFiles(root, VERIFY_SKIP_DIRS, mapOf("VERIFY_CHANGED_FILES" to "{not json"))
        assertEquals(emptyList(), changed)
    }

    @Test
    fun outsideRepoEntriesAreSkippedNotCrashing() {
        val root = tempDir()
        val inside = java.io.File(root, "apps/demo/src/a.ts").apply {
            parentFile.mkdirs()
            writeText("x")
        }
        val outsideName = "../" + java.io.File.createTempFile("outside-", ".ts").name
        val changed = changedFiles(
            root,
            VERIFY_SKIP_DIRS,
            mapOf("VERIFY_CHANGED_FILES" to "[\"$outsideName\", \"apps/demo/src/a.ts\"]"),
        )
        assertEquals(listOf(inside.canonicalFile), changed)
    }
}

class ScopedSpecsTest {
    @Test
    fun scopesFileToolsAndTypechecks() {
        val root = tempDir()
        val demo = java.io.File(root, "apps/demo")
        java.io.File(demo, "src").mkdirs()
        java.io.File(demo, "package.json").writeText("{\"name\":\"demo\"}")
        val source = java.io.File(demo, "src/a.ts")
        val config = java.io.File(root, "taplo.toml")
        source.parentFile.mkdirs()
        source.writeText("")
        config.writeText("")

        val entries = verifySpecs(root, listOf(source, config), fix = false, scoped = true)
        val labels = entries.map { it.label }.toSet()
        val commands = entries.associate { it.label to it.argv }

        assertTrue("tsc[demo]" in labels)
        assertTrue("biome" in labels)
        assertTrue("biome-lint" in labels)
        assertTrue("taplo" in labels)
        assertTrue("gitleaks" !in labels)
        assertTrue(source.absolutePath in commands.getValue("biome"))
        assertTrue(config.absolutePath !in commands.getValue("biome"))
        assertTrue(config.absolutePath in commands.getValue("taplo"))
        assertTrue("." !in commands.getValue("biome"))
        assertTrue(source.absolutePath in commands.getValue("biome-lint"))
        assertTrue("--error-on-warnings" in commands.getValue("biome-lint"))
        assertTrue("--no-errors-on-unmatched" in commands.getValue("biome-lint"))
        assertTrue("." !in commands.getValue("biome-lint"))
    }

    @Test
    fun sharedTsconfigChangeChecksItsWorkspace() {
        val root = tempDir()
        val stock = java.io.File(root, "apps/sloan")
        stock.mkdirs()
        java.io.File(stock, "package.json").writeText("{\"name\":\"sloan\"}")
        val entries = workspaceTypechecks(root, listOf(java.io.File(stock, "tsconfig.base.json")), tool = "npm")
        assertEquals(
            listOf(
                VerifyCheck(
                    "tsc[sloan]",
                    "npm",
                    listOf("npm", "run", "typecheck", "--workspace", "sloan", "--if-present"),
                ),
            ),
            entries,
        )
        val bunEntries = workspaceTypechecks(root, listOf(java.io.File(stock, "tsconfig.base.json")), tool = "bun")
        assertEquals(
            listOf(
                VerifyCheck(
                    "tsc[sloan]",
                    "bun",
                    listOf("bun", "run", "--filter", "sloan", "--if-present", "typecheck"),
                ),
            ),
            bunEntries,
        )
    }

    @Test
    fun rootTypeChangeChecksEveryWorkspace() {
        val root = tempDir()
        java.io.File(root, "package.json").writeText("{\"name\":\"root\"}")
        val entries = workspaceTypechecks(root, listOf(java.io.File(root, "tsconfig.json")), tool = "npm")
        assertEquals(
            listOf(VerifyCheck("tsc", "npm", listOf("npm", "run", "typecheck"))),
            entries,
        )
    }
}
