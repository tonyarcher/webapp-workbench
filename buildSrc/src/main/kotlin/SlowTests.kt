package workbench

import org.gradle.api.Project

/*
 * Slow-test duration budget: reads the JUnit XML Gradle leaves under
 * apps/<app>/api/build/test-results/test and fails when a test class costs
 * more than its allowance in tools/slow_test_baseline.json.
 *
 * The unit is the class, not the test. The first test in a class pays
 * Mockito/Spring warmup, so a per-test cap would always blame whichever test
 * happens to run first. A class absent from the baseline is capped at
 * SLOW_TEST_DEFAULT_CAP_SECONDS instead of being allowed freely.
 */

data class ClassDuration(val name: String, val seconds: Double)

data class SlowTestViolation(val name: String, val seconds: Double, val budget: Double, val hasBaseline: Boolean)

const val SLOW_TEST_DEFAULT_CAP_SECONDS = 5.0

// Machines differ by more than a few percent. The allowance absorbs that
// without letting a class double, and the baseline only ever shrinks.
const val SLOW_TEST_TOLERANCE = 1.25
const val SLOW_TEST_HEADROOM_SECONDS = 0.5

private val SLOW_TEST_BASELINE_RELATIVE = java.io.File("tools", "slow_test_baseline.json").path

/** Per-class seconds from one JUnit XML document. Throws on malformed XML. */
internal fun parseTestDurations(xml: String): List<ClassDuration> {
    val factory = javax.xml.parsers.DocumentBuilderFactory.newInstance()
    factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true)
    factory.isExpandEntityReferences = false
    val document = try {
        factory.newDocumentBuilder().parse(xml.byteInputStream())
    } catch (error: Exception) {
        throw IllegalArgumentException("cannot parse JUnit XML: ${error.message}")
    }
    val nodes = document.getElementsByTagName("testcase")
    val totals = LinkedHashMap<String, Double>()
    for (index in 0 until nodes.length) {
        val element = nodes.item(index) as? org.w3c.dom.Element ?: continue
        val name = element.getAttribute("classname")
        if (name.isEmpty()) continue
        val raw = element.getAttribute("time")
        val seconds = if (raw.isEmpty()) {
            0.0
        } else {
            raw.toDoubleOrNull()
                ?: throw IllegalArgumentException("testcase $name has a non-numeric time '$raw'")
        }
        if (!seconds.isFinite() || seconds < 0) {
            throw IllegalArgumentException("testcase $name has an invalid time '$raw'")
        }
        totals[name] = (totals[name] ?: 0.0) + seconds
    }
    val durations = totals.map { (name, seconds) -> ClassDuration(name, seconds) }
    return durations
}

/** Sum durations of the same class across modules and result files. */
internal fun mergeDurations(vararg groups: List<ClassDuration>): List<ClassDuration> {
    val totals = LinkedHashMap<String, Double>()
    for (group in groups) {
        for (duration in group) {
            totals[duration.name] = (totals[duration.name] ?: 0.0) + duration.seconds
        }
    }
    val merged = totals.map { (name, seconds) -> ClassDuration(name, seconds) }
    return merged
}

/**
 * Recorded seconds per class; a missing baseline is empty.
 * Throws IllegalArgumentException on a malformed baseline.
 */
internal fun loadSlowTestBaseline(root: java.io.File): Map<String, Double> {
    val path = java.io.File(root, SLOW_TEST_BASELINE_RELATIVE)
    if (!path.isFile) return emptyMap()
    val text = path.readText()
    // Strict first: JsonSlurper accepts trailing commas that the budget file
    // should not hide behind.
    val strictError = strictJsonError(text)
    if (strictError != null) {
        throw IllegalArgumentException("cannot read slow-test baseline $path: $strictError")
    }
    val data = try {
        groovy.json.JsonSlurper().parseText(text)
    } catch (error: Exception) {
        throw IllegalArgumentException("cannot read slow-test baseline $path: ${error.message}")
    }
    if (data !is Map<*, *>) {
        throw IllegalArgumentException("slow-test baseline $path must be a JSON object")
    }
    val baseline = LinkedHashMap<String, Double>()
    for ((key, value) in data) {
        if (value !is Number) {
            throw IllegalArgumentException("slow-test baseline $path: seconds for '$key' must be a number")
        }
        val seconds = value.toDouble()
        if (!seconds.isFinite() || seconds < 0) {
            throw IllegalArgumentException("slow-test baseline $path: seconds for '$key' must be non-negative")
        }
        baseline[key.toString()] = seconds
    }
    return baseline
}

/** Allowance for one class: its baseline with tolerance, or the default cap. */
internal fun slowTestBudgetFor(name: String, baseline: Map<String, Double>): Double {
    val recorded = baseline[name] ?: return SLOW_TEST_DEFAULT_CAP_SECONDS
    val budget = maxOf(recorded * SLOW_TEST_TOLERANCE, recorded + SLOW_TEST_HEADROOM_SECONDS)
    return budget
}

/** Classes over their allowance, worst overage first. */
internal fun slowTestViolations(
    durations: List<ClassDuration>,
    baseline: Map<String, Double>,
): List<SlowTestViolation> {
    val violations = durations.mapNotNull { duration ->
        val budget = slowTestBudgetFor(duration.name, baseline)
        if (duration.seconds <= budget) {
            null
        } else {
            SlowTestViolation(duration.name, duration.seconds, budget, duration.name in baseline)
        }
    }
    val sorted = violations.sortedWith(
        compareByDescending<SlowTestViolation> { it.seconds - it.budget }.thenBy { it.name },
    )
    return sorted
}

/**
 * JUnit XML files under apps/<app>/api/build/test-results/test.
 * `apps` keeps only the named app directories and `sinceMillis` keeps only
 * files written at or after that time, so a scoped pre-push run does not read
 * leftovers from an earlier one.
 */
internal fun testResultFiles(
    root: java.io.File,
    apps: Set<String> = emptySet(),
    sinceMillis: Long? = null,
): List<java.io.File> {
    val appsDirectory = java.io.File(root, "apps")
    if (!appsDirectory.isDirectory) return emptyList()
    val files = appsDirectory.listFiles().orEmpty()
        .filter { it.isDirectory && (apps.isEmpty() || it.name in apps) }
        .flatMap { app ->
            val directory = java.io.File(app, "api/build/test-results/test")
            directory.listFiles { file -> file.isFile && file.extension == "xml" }.orEmpty().toList()
        }
        .filter { sinceMillis == null || it.lastModified() >= sinceMillis }
    return files.sortedBy { it.path }
}

/**
 * Gradle entry point: read the JUnit results and compare with the baseline.
 * Pre-push passes the API projects it ran and the time it started, so only XML
 * from this run counts. An up-to-date test task keeps its valid XML, so its
 * files are not time-filtered. A standalone call reads whatever is on disk.
 */
fun Project.runTestBudget(services: List<String> = emptyList(), sinceMillis: Long? = null): Int {
    val files = if (services.isEmpty()) {
        testResultFiles(rootDir)
    } else {
        services.flatMap { service ->
            // radio-api lives in apps/radio-station/api, so derive the app
            // directory from the project instead of the service name.
            val app = project(":$service").projectDir.parentFile.name
            val executed = project(":$service").tasks.getByName("test").state.executed
            testResultFiles(rootDir, setOf(app), if (executed) sinceMillis else null)
        }.distinctBy { it.path }
    }
    if (files.isEmpty()) {
        println("SKIP slow-tests (no JUnit results under apps/*/api/build/test-results; run the API tests first)")
        return 0
    }
    val baseline = try {
        loadSlowTestBaseline(rootDir)
    } catch (error: Exception) {
        println("FAIL slow-tests (${error.message})")
        return 1
    }
    val parsed = try {
        files.flatMap { parseTestDurations(it.readText()) }
    } catch (error: IllegalArgumentException) {
        println("FAIL slow-tests (${error.message})")
        return 1
    }
    val durations = mergeDurations(parsed)
    val violations = slowTestViolations(durations, baseline)
    if (violations.isEmpty()) {
        val slowest = durations.maxByOrNull { it.seconds }
        val label = if (slowest == null) "none" else "${slowest.name} %.2fs".format(slowest.seconds)
        println("PASS slow-tests (${durations.size} classes, slowest $label)")
        return 0
    }
    println("FAIL slow-tests (over the duration budget)")
    for (violation in violations) {
        val limit = if (violation.hasBaseline) "baseline" else "cap, no baseline"
        println("  %6.2fs > %5.2fs %-18s %s".format(violation.seconds, violation.budget, limit, violation.name))
    }
    println("  Speed it up (share context, latches, slices) or shrink the baseline; never raise it.")
    return 1
}
