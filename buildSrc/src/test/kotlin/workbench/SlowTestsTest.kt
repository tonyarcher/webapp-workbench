package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class SlowTestDurationsTest {
    private fun xml(vararg cases: Pair<String, String>): String {
        val body = cases.joinToString("\n") { (cls, time) ->
            """    <testcase name="t" classname="$cls" time="$time"/>"""
        }
        return """<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="suite">
$body
</testsuite>
"""
    }

    @Test
    fun testcasesOfOneClassAreSummed() {
        val parsed = parseTestDurations(xml("a.B" to "0.5", "a.B" to "0.25", "a.C" to "1.0"))
        assertEquals(
            mapOf("a.B" to 0.75, "a.C" to 1.0),
            parsed.associate { it.name to it.seconds },
        )
    }

    @Test
    fun missingTimeCountsAsZero() {
        val parsed = parseTestDurations(
            """<testsuite><testcase name="t" classname="a.B"/></testsuite>""",
        )
        assertEquals(listOf(ClassDuration("a.B", 0.0)), parsed)
    }

    @Test
    fun missingClassnameIsIgnored() {
        val parsed = parseTestDurations(
            """<testsuite><testcase name="t" time="2.0"/></testsuite>""",
        )
        assertEquals(emptyList(), parsed)
    }

    @Test
    fun malformedXmlFails() {
        assertFailsWith<IllegalArgumentException> { parseTestDurations("<testsuite><testcase") }
    }

    @Test
    fun nonNumericTimeFails() {
        assertFailsWith<IllegalArgumentException> {
            parseTestDurations("""<testsuite><testcase classname="a.B" time="soon"/></testsuite>""")
        }
    }

    @Test
    fun negativeTimeFails() {
        assertFailsWith<IllegalArgumentException> {
            parseTestDurations("""<testsuite><testcase classname="a.B" time="-1"/></testsuite>""")
        }
    }

    @Test
    fun nonFiniteTimeFails() {
        assertFailsWith<IllegalArgumentException> {
            parseTestDurations("""<testsuite><testcase classname="a.B" time="NaN"/></testsuite>""")
        }
    }

    @Test
    fun resultFilesAreCollectedFromApiBuildTrees() {
        val root = tempDir()
        val results = java.io.File(root, "apps/demo/api/build/test-results/test").apply { mkdirs() }
        java.io.File(results, "TEST-a.B.xml").writeText("<testsuite/>")
        java.io.File(results, "notes.txt").writeText("ignored")
        java.io.File(root, "apps/demo/e2e").mkdirs()
        assertEquals(
            listOf(java.io.File(results, "TEST-a.B.xml").path),
            testResultFiles(root).map { it.path },
        )
    }

    @Test
    fun resultFilesHonourTheRunScope() {
        val root = tempDir()
        val ran = java.io.File(root, "apps/demo/api/build/test-results/test").apply { mkdirs() }
        val other = java.io.File(root, "apps/other/api/build/test-results/test").apply { mkdirs() }
        val fresh = java.io.File(ran, "TEST-fresh.xml").apply { writeText("<testsuite/>") }
        val stale = java.io.File(ran, "TEST-stale.xml").apply { writeText("<testsuite/>") }
        java.io.File(other, "TEST-other.xml").writeText("<testsuite/>")
        val cutoff = System.currentTimeMillis()
        fresh.setLastModified(cutoff)
        stale.setLastModified(cutoff - 60_000)
        assertEquals(
            listOf(fresh.path),
            testResultFiles(root, setOf("demo"), cutoff - 1_000).map { it.path },
        )
    }

    @Test
    fun durationsFromSeveralModulesAreMerged() {
        val merged = mergeDurations(
            listOf(ClassDuration("a.B", 1.0), ClassDuration("a.C", 2.0)),
            listOf(ClassDuration("a.B", 0.5)),
        )
        assertEquals(mapOf("a.B" to 1.5, "a.C" to 2.0), merged.associate { it.name to it.seconds })
    }
}

class SlowTestBaselineTest {
    private fun projectWithBaseline(root: java.io.File, text: String) {
        val tools = java.io.File(root, "tools")
        tools.mkdirs()
        java.io.File(tools, "slow_test_baseline.json").writeText(text)
    }

    @Test
    fun missingBaselineIsEmpty() {
        assertEquals(emptyMap(), loadSlowTestBaseline(tempDir()))
    }

    @Test
    fun baselineReadsSeconds() {
        val root = tempDir()
        projectWithBaseline(root, """{"a.B": 2.5, "a.C": 1}""")
        assertEquals(mapOf("a.B" to 2.5, "a.C" to 1.0), loadSlowTestBaseline(root))
    }

    @Test
    fun negativeBaselineFails() {
        val root = tempDir()
        projectWithBaseline(root, """{"a.B": -1}""")
        assertFailsWith<IllegalArgumentException> { loadSlowTestBaseline(root) }
    }

    @Test
    fun nonNumberBaselineFails() {
        val root = tempDir()
        projectWithBaseline(root, """{"a.B": "slow"}""")
        assertFailsWith<IllegalArgumentException> { loadSlowTestBaseline(root) }
    }

    @Test
    fun baselineBudgetAddsToleranceAndHeadroom() {
        // Whichever allowance is larger: 25% growth, or half a second.
        assertEquals(2.0 * SLOW_TEST_TOLERANCE, slowTestBudgetFor("a.B", mapOf("a.B" to 2.0)))
        assertEquals(SLOW_TEST_DEFAULT_CAP_SECONDS, slowTestBudgetFor("a.New", mapOf("a.B" to 2.0)))
    }

    @Test
    fun classOverItsBudgetIsReported() {
        val baseline = mapOf("a.B" to 1.0)
        val violations = slowTestViolations(listOf(ClassDuration("a.B", 3.0)), baseline)
        assertEquals(listOf(SlowTestViolation("a.B", 3.0, 1.5, true)), violations)
    }

    @Test
    fun classWithinItsBudgetPasses() {
        val baseline = mapOf("a.B" to 1.0)
        assertEquals(emptyList(), slowTestViolations(listOf(ClassDuration("a.B", 1.4)), baseline))
    }

    @Test
    fun newClassOverDefaultCapIsReported() {
        val violations = slowTestViolations(
            listOf(ClassDuration("a.New", SLOW_TEST_DEFAULT_CAP_SECONDS + 1)),
            emptyMap(),
        )
        assertEquals(1, violations.size)
        assertEquals(false, violations.single().hasBaseline)
    }

    @Test
    fun removedClassInBaselineIsNotAViolation() {
        assertEquals(emptyList(), slowTestViolations(emptyList(), mapOf("a.Gone" to 4.0)))
    }
}
