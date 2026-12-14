package workbench

/*
 * CI Gradle-flag guard, ported from tools/ci_test.py: the rate limiter's
 * Postgres slice test sits behind -Pintegration, so every JVM (checkAll)
 * step in ci.yml must enable it and none may disable it. Line-based scan,
 * keyed on the ./gradlew binary so both step spellings count; comment lines
 * are skipped.
 */

const val CI_JVM_TASK = "checkAll"

private val CI_FLAG: Regex = Regex("-Pintegration(?:=([^\\s;&|()]*))?(?=$|[\\s;&|()])", RegexOption.IGNORE_CASE)
private val CI_DISABLED_BUILD: Regex = Regex("val disabledFlagValues = setOf\\(([^)]*)\\)")

/** (line number, args after ./gradlew) for each gradlew step; comment lines skipped. */
internal fun ciGradleSteps(text: String): List<Pair<Int, String>> {
    val out = mutableListOf<Pair<Int, String>>()
    text.lineSequence().forEachIndexed { index, line ->
        if (line.trimStart().startsWith("#") || !line.contains("./gradlew")) return@forEachIndexed
        out.add((index + 1) to line.substringAfter("./gradlew"))
    }
    return out
}

/** The part of a step the shell would run, without a trailing comment. */
internal fun ciStepCommand(args: String): String = args.split(Regex("\\s#"), limit = 2).first()

/** Every value the shell would pass for -Pintegration, lowercased (bare flag reads as ""). */
internal fun ciFlagValues(commandText: String): List<String> = CI_FLAG.findAll(commandText).map { match ->
    (match.groupValues.getOrNull(1) ?: "").trim('"', '\'').lowercase()
}.toList()

/** The steps that run the JVM verification task. */
internal fun ciJvmSteps(text: String): List<Pair<Int, String>> =
    ciGradleSteps(text).filter { (_, args) -> CI_JVM_TASK in ciStepCommand(args) }

/** The spellings the Gradle parser treats as off, read from the parser in the API build file. */
internal fun ciDisabledFlagValues(buildText: String): Set<String> {
    val match = CI_DISABLED_BUILD.find(buildText) ?: return emptySet()
    return Regex("\"([^\"]*)\"").findAll(match.groupValues[1]).map { it.groupValues[1] }.toSet()
}

/** Problems when a checkAll step in ci.yml lacks -Pintegration or disables it. */
internal fun ciFlagProblems(workflowText: String, buildText: String): List<String> {
    val problems = mutableListOf<String>()
    val steps = ciJvmSteps(workflowText)
    if (steps.isEmpty()) problems.add("no ./gradlew $CI_JVM_TASK step found in CI")
    val disabled = ciDisabledFlagValues(buildText)
    if (disabled.isEmpty()) problems.add("could not read the disabled -Pintegration spellings from the API build")
    for ((number, args) in steps) {
        val command = ciStepCommand(args)
        val values = ciFlagValues(command)
        if (values.isEmpty()) {
            problems.add(
                "ci.yml line $number runs $CI_JVM_TASK without -Pintegration, so the " +
                    "Postgres slice test is excluded and the build passes without it",
            )
        }
        for (value in values) {
            if (value in disabled) {
                problems.add("ci.yml line $number sets -Pintegration=$value, which disables the profile")
            }
        }
    }
    return problems
}
