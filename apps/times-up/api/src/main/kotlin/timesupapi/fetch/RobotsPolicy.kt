package timesupapi.fetch

import java.util.Locale

private const val MILLIS_PER_SECOND = 1_000L
private val USER_AGENTS = setOf("*", "timesup", "times-up")

internal data class RobotsRule(val pattern: String, val allow: Boolean)
internal data class RobotsPolicy(val rules: List<RobotsRule>, val crawlDelayMs: Long)
private data class ParsedBlock(val agents: List<String>, val policy: RobotsPolicy)

internal object RobotsPolicyParser {
    fun parse(text: String): RobotsPolicy {
        val parsed = blocks(text).mapNotNull(::parseBlock)
        val specific = parsed.filter { block -> block.agents.any { it in USER_AGENTS - "*" } }
        val wildcard = parsed.filter { block -> "*" in block.agents }
        return (specific.firstOrNull() ?: wildcard.firstOrNull())?.policy ?: RobotsPolicy(emptyList(), 0L)
    }

    private fun blocks(text: String): List<List<String>> =
        text.lineSequence().map(String::trim).fold(mutableListOf<MutableList<String>>()) { blocks, line ->
            if (line.isEmpty()) {
                if (blocks.lastOrNull()?.isNotEmpty() == true) blocks.add(mutableListOf())
            } else {
                if (blocks.isEmpty()) blocks.add(mutableListOf())
                blocks.last().add(line)
            }
            blocks
        }

    private fun parseBlock(lines: List<String>): ParsedBlock? {
        val agents = mutableListOf<String>()
        val rules = mutableListOf<RobotsRule>()
        var crawlDelayMs = 0L
        for (raw in lines) {
            val (key, value) = directive(raw) ?: continue
            applyDirective(key, value, agents, rules)?.let { crawlDelayMs = it }
        }
        if (agents.isEmpty()) return null
        return ParsedBlock(agents, RobotsPolicy(rules, crawlDelayMs))
    }

    private fun directive(raw: String): Pair<String, String>? {
        val line = raw.substringBefore('#').trim()
        val split = line.indexOf(':')
        if (split <= 0) return null
        return line.substring(0, split).trim().lowercase(Locale.ROOT) to line.substring(split + 1).trim()
    }

    private fun applyDirective(
        key: String,
        value: String,
        agents: MutableList<String>,
        rules: MutableList<RobotsRule>,
    ): Long? = when (key) {
        "user-agent" -> {
            if (rules.isEmpty()) agents.add(value.lowercase(Locale.ROOT))
            null
        }

        "disallow" -> {
            addRule(value, false, rules)
            null
        }

        "allow" -> {
            addRule(value, true, rules)
            null
        }

        "crawl-delay" -> parseCrawlDelay(value)

        else -> null
    }

    private fun addRule(value: String, allow: Boolean, rules: MutableList<RobotsRule>) {
        if (value.isNotEmpty()) rules.add(RobotsRule(value, allow))
    }

    private fun parseCrawlDelay(value: String): Long =
        value.toDoubleOrNull()?.times(MILLIS_PER_SECOND)?.toLong()?.coerceAtLeast(0L) ?: 0L
}

internal fun RobotsPolicy.allows(path: String): Boolean {
    val matches = rules.mapNotNull { rule ->
        if (!rule.matches(path)) null else rule.pattern.length to rule.allow
    }
    val best = matches.maxWithOrNull(compareBy<Pair<Int, Boolean>> { it.first }.thenBy { it.second }) ?: return true
    return best.second
}

private fun RobotsRule.matches(path: String): Boolean {
    val anchored = pattern.endsWith("$")
    val body = if (anchored) pattern.dropLast(1) else pattern
    val regex = body.split('*').joinToString(".*") { Regex.escape(it) }
    return Regex(regex + if (anchored) "$" else ".*").containsMatchIn(path)
}
