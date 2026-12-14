package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class DocRotTest {
    companion object {
        private val root: java.io.File by lazy { findRepoRoot() }
        private val docs: List<java.io.File> by lazy { docFiles(root) }
        private val entries: Set<String> by lazy { repoEntries(root) }
        private val scripts: Set<String> by lazy { npmScriptNames(root) }
        private val generated: Set<String> by lazy {
            ignoredPaths(
                root,
                docs.flatMap { doc ->
                    pathClaims(doc).flatMap { token -> docCandidatePaths(root, doc, token) }
                }.toSet(),
            )
        }
        private val ignoredGlobs: Set<String> by lazy {
            ignoredPaths(
                root,
                docs.flatMap { doc ->
                    globClaims(doc).flatMap { prefix -> ignoredPrefixCandidates(root, doc, prefix) }
                }.toSet(),
            )
        }
        private val gradleText: String by lazy {
            // Tasks register in the root script and in buildSrc registration
            // helpers; the derivation reads both, as the build derives from both.
            val rootScripts = listOf("build.gradle.kts", "settings.gradle.kts")
                .map { java.io.File(root, it) }
                .filter { it.isFile }
            val buildSrcMain = java.io.File(root, "buildSrc/src/main/kotlin")
            val buildSrcFiles = if (buildSrcMain.isDirectory) {
                buildSrcMain.listFiles()?.filter { it.isFile && (it.name.endsWith(".kt") || it.name.endsWith(".kts")) }
                    ?: emptyList()
            } else {
                emptyList()
            }
            (rootScripts + buildSrcFiles).joinToString("\n") { it.readText() }
        }
        private val appsCount: Int by lazy { catalogAppCount(root) }
    }

    private fun rel(doc: java.io.File): String = doc.relativeTo(root).invariantSeparatorsPath

    private fun danglingPaths(): List<String> {
        val out = mutableListOf<String>()
        for (doc in docs) {
            val docRel = rel(doc)
            for (token in pathClaims(doc).sorted()) {
                if ((docRel to token) in DOC_NEGATED) continue
                if (docCandidatePaths(root, doc, token).intersect(generated).isNotEmpty()) continue
                if (!docResolves(root, doc, token, entries)) {
                    out.add("$docRel names '$token', which does not exist")
                }
            }
        }
        return out
    }

    @Test
    fun documentedPathsExist() {
        assertEquals(emptyList(), danglingPaths())
    }

    @Test
    fun documentedGlobPrefixesExist() {
        val problems = mutableListOf<String>()
        for (doc in docs) {
            val docRel = rel(doc)
            for (prefix in globClaims(doc).sorted()) {
                if ((docRel to prefix) in DOC_NEGATED) continue
                if (ignoredPrefixCandidates(root, doc, prefix).intersect(ignoredGlobs).isNotEmpty()) continue
                if (!docResolves(root, doc, prefix, entries)) {
                    problems.add("$docRel globs $prefix/*, which does not exist")
                }
            }
        }
        assertEquals(emptyList(), problems)
    }

    @Test
    fun globPrefixExtraction() {
        val doc = java.io.File(prePushTempDir(), "AGENTS.md")
        doc.writeText(
            "Real: `apps/*` and `apps/*/src/web-components/` and `tools/*`.\n" +
                "Widened filename: `scripts/complete-*.bash`.\n" +
                "Not a claim: `<app>/*`, `a|b/*`, `\${x}/*`, `.env.*`.\n" +
                "Deleted: `packages/*` and `libs/*`.\n",
        )
        assertEquals(setOf("apps", "tools", "scripts", "packages", "libs"), globClaims(doc))
    }

    @Test
    fun globOverGeneratedOutputIsNotAFinding() {
        assertFalse("dist" in entries)
        assertFalse(docResolves(root, java.io.File(root, "AGENTS.md"), "dist", entries))
        assertTrue("dist/" in ignoredPaths(root, setOf("dist/")))
        // The bare-name negative only holds when the directory is absent,
        // which depends on whether e2e ran here; the slashed form is the
        // assertion that holds either way (the Python suite had the same
        // environment sensitivity).
        assertTrue("playwright-report/" in ignoredPaths(root, setOf("playwright-report/")))
        val doc = java.io.File(prePushTempDir(), "AGENTS.md")
        doc.writeText("Build output lands in `dist/*`.\n")
        assertEquals(setOf("dist"), globClaims(doc))
        assertEquals(setOf("dist/"), ignoredPrefixCandidates(root, doc, "dist"))
    }

    @Test
    fun deletedDirectoryFailsGlobCheck() {
        val doc = java.io.File(prePushTempDir(), "AGENTS.md")
        doc.writeText("Shared libraries live in `packages/*`.\n")
        assertEquals(setOf("packages"), globClaims(doc))
        assertFalse(docResolves(findRepoRoot(), doc, "packages", setOf("apps/", "apps/basketball/")))
    }

    @Test
    fun documentedNpmScriptsExist() {
        val missing =
            missingDocClaims(root, docs, NPM_RUN_CLAIM, { name -> scriptClaimed(name, scripts) }) { rel, name ->
                "$rel runs npm script '$name', which no package.json declares"
            }
        assertEquals(emptyList(), missing)
    }

    @Test
    fun documentedGradleTasksExist() {
        val missing = missingDocClaims(root, docs, GRADLE_TASK_CLAIM, { name ->
            Regex("\\b" + Regex.escape(name) + "\\b").containsMatchIn(gradleText)
        }) { rel, name ->
            "$rel runs gradle task '$name', which the build does not declare"
        }
        assertEquals(emptyList(), missing)
    }

    @Test
    fun documentedCountsAgreeWithRepo() {
        val problems = mutableListOf<String>()
        for (doc in docs) {
            for (match in COUNT_BARE_CLAIM.findAll(readDoc(doc))) {
                val (number, noun) = match.groupValues[1] to match.groupValues[2]
                val actual = if (noun == "apps") appsCount else null
                if (actual != null && number.toInt() != actual) {
                    problems.add("${rel(doc)} says $number $noun, but the repo has $actual")
                }
            }
        }
        assertEquals(emptyList(), problems)
    }

    @Test
    fun countPatternMatchesKnownClaims() {
        fun find(text: String): List<Pair<String, String>> =
            COUNT_BARE_CLAIM.findAll(text).map { it.groupValues[1] to it.groupValues[2] }.toList()
        assertEquals(listOf("11" to "apps"), find("lists 7 of 11 apps"))
        assertEquals(listOf("16" to "apps"), find("2 of 16 apps use plain Vite"))
        assertEquals(listOf("7" to "packages"), find("all 7 packages"))
    }

    @Test
    fun generatedPathsAreRecognisedAbsentFromDisk() {
        val candidates = setOf(
            "deploy/nginx/default.conf",
            "dist/sw.js",
            "apps.json",
            "scripts/complete-deploy.bash",
        )
        assertEquals(setOf("deploy/nginx/default.conf", "dist/sw.js"), ignoredPaths(root, candidates))
    }

    @Test
    fun onlyColonTemplatesGetPrefixLeniency() {
        val known = setOf("format:check", "dev:baseball", "build")
        assertTrue(scriptClaimed("format:check", known))
        assertTrue(scriptClaimed("build", known))
        assertTrue(scriptClaimed("dev:", known))
        assertFalse(scriptClaimed("format", known))
        assertFalse(scriptClaimed("dev", known))
    }

    @Test
    fun exclusionsStateAReason() {
        val bare = DOC_NEGATED.entries.filter { it.value.isBlank() }.map { "${it.key.first} ignores ${it.key.second}" }
        assertEquals(emptyList(), bare)
    }

    @Test
    fun scansStillMatch() {
        val paths = docs.sumOf { pathClaims(it).size }
        val scriptClaims = docs.sumOf { NPM_RUN_CLAIM.findAll(readDoc(it)).count() }
        val taskClaims = docs.sumOf { GRADLE_TASK_CLAIM.findAll(readDoc(it)).count() }
        assertTrue(paths >= DOC_MIN_PATHS, "path scan matched only $paths claims")
        assertTrue(scriptClaims >= DOC_MIN_SCRIPTS, "npm scan matched only $scriptClaims claims")
        assertTrue(taskClaims >= DOC_MIN_TASKS, "gradle scan matched only $taskClaims claims")
    }
}

class CiAuditMatrixTest {
    @Test
    fun everyAuditRunsInCi() {
        val root = findRepoRoot()
        val text = java.io.File(root, ".github/workflows/ci.yml").readText()
        val audited = auditDirs(root)
        val gated = ciMatrixDirs(text)
        assertTrue(audited.isNotEmpty(), "no playwright.config.ts found at all")
        assertTrue(gated.isNotEmpty(), "no a11y matrix entries parsed at all")
        assertEquals(emptyList(), (audited - gated).sorted())
        assertEquals(emptyList(), (gated - audited).sorted())
    }

    @Test
    fun matrixExtraction() {
        val synthetic = """
            jobs:
                web:
                    steps:
                        - run: npm test
                a11y:
                    strategy:
                        matrix:
                            # comment lines and blanks do not end the list

                            dir:
                                - apps/baseball
                                - "apps/times-up/app"
                    steps:
                        - run: npm run test:e2e
                jvm:
                    steps:
                        - run: ./gradlew checkAll
        """.trimIndent()
        assertEquals(setOf("apps/baseball", "apps/times-up/app"), ciMatrixDirs(synthetic))
        assertEquals(emptySet(), ciMatrixDirs("jobs:\n    web:\n      steps: []\n"))
        val grouped = """
            jobs:
                a11y:
                    strategy:
                        matrix:
                            include:
                                - name: baseball-rss
                                  dirs: apps/baseball apps/times-up/app
                                - name: radio
                                  dirs: "apps/radio-station"
                    steps:
                        - run: npm run test:e2e
                jvm:
                    steps:
                        - run: ./gradlew checkAll
        """.trimIndent()
        assertEquals(setOf("apps/baseball", "apps/times-up/app", "apps/radio-station"), ciMatrixDirs(grouped))
    }
}
