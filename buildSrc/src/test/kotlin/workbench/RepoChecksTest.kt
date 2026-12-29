package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AppsCatalogChecksTest {
    @Test
    fun catalogContractHolds() {
        val problems = appsCatalogProblems(findRepoRoot())
        assertEquals(emptyList(), problems, "apps.json contract problems: $problems")
    }
}

class LockfileChecksTest {
    @Test
    fun everyNativeBindingForEveryPlatformIsLocked() {
        val problems = lockfileProblems(lockfilePackages(findRepoRoot()))
        assertEquals(emptyList(), problems)
    }
}

class RepoHygieneChecksTest {
    @Test
    fun hardcodedEnvValuesAreReportedAsWarning() {
        // Warn-only by convention (as in the Python suite): the printed list is
        // the deliverable. Synthetic cases pin the detection itself.
        val root = prePushTempDir()
        val main = java.io.File(root, "apps/demo/src/main/kotlin/A.kt")
        main.parentFile.mkdirs()
        main.writeText("val host = \"localhost\"\n// localhost in a comment\nval ok = 1\n")
        val testFile = java.io.File(root, "apps/demo/src/test/kotlin/B.kt")
        testFile.parentFile.mkdirs()
        testFile.writeText("val url = \"http://localhost:3000\"\n")
        val hits = hardcodedEnvHits(root)
        assertEquals(1, hits.size)
        assertTrue(hits.single().contains("A.kt:1"))

        // The live tree scan runs and reports whatever backlog exists.
        val liveHits = hardcodedEnvHits(findRepoRoot())
        if (liveHits.isNotEmpty()) {
            println("WARNING: hardcoded environment values in Kotlin source:")
            liveHits.forEach { println("  $it") }
        }
    }

    @Test
    fun noPgImportInUiTrees() {
        assertEquals(emptyList(), pgImportHits(findRepoRoot()))
    }

    @Test
    fun baseballPathMatchesGrid() {
        assertEquals(emptyList(), baseballSyncProblems(findRepoRoot()))
    }
}

class CiFlagsTest {
    private val synthetic = """
          - run: ./gradlew checkAll --console=plain
          - name: JVM
            run: ./gradlew checkAll -Pintegration=true
          # ./gradlew checkAll is prose only
          - run: ./gradlew buildAll
    """.trimIndent()

    @Test
    fun scanFindsBothStepSpellings() {
        assertEquals(listOf(1, 3, 5), ciGradleSteps(synthetic).map { it.first })
        assertEquals(listOf(1, 3), ciJvmSteps(synthetic).map { it.first })
    }

    @Test
    fun everyJvmStepEnablesTheProfile() {
        // Synthetic line 1 deliberately lacks the flag (it exists to pin the
        // scan); line 3 is the flagged spelling the real workflow uses.
        val flagged = ciJvmSteps(synthetic).map { it.first to ciFlagValues(ciStepCommand(it.second)) }
        assertEquals(emptyList(), flagged.first { it.first == 1 }.second)
        assertTrue(flagged.first { it.first == 3 }.second.isNotEmpty())
    }

    @Test
    fun commentParkedFlagDoesNotCount() {
        assertEquals(emptyList(), ciFlagValues(ciStepCommand(" checkAll # -Pintegration=true")))
    }

    @Test
    fun disabledSpellingsComeFromTheBuild() {
        val build = "val disabledFlagValues = setOf(\"false\", \"off\", \"\")"
        assertEquals(setOf("false", "off", ""), ciDisabledFlagValues(build))
        val flaggedOnly = "          - run: ./gradlew checkAll -Pintegration=true"
        assertEquals(emptyList(), ciFlagProblems(flaggedOnly, build))
        val problems = ciFlagProblems(synthetic, build)
        assertTrue(problems.any { it.contains("line 1") } && problems.none { it.contains("line 3") })
    }

    @Test
    fun missingFlagIsReportedOnTheRealWorkflow() {
        val root = findRepoRoot()
        val workflow = java.io.File(root, ".github/workflows/ci.yml").readText()
        val steps = ciJvmSteps(workflow)
        assertFalse(steps.isEmpty())
        for ((line, args) in steps) {
            val values = ciFlagValues(ciStepCommand(args))
            assertTrue(values.isNotEmpty(), "ci.yml line $line runs $CI_JVM_TASK without -Pintegration")
            assertTrue(
                values.none { it in setOf("", "false", "0", "no", "off") },
                "ci.yml line $line disables -Pintegration with $values",
            )
        }
    }
}
