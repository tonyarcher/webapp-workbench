package workbench

/*
 * Pointer-handler reachability scan, ported from tools/a11y_handlers_test.py.
 * Warns (never fails) on @click/@pointerdown bindings on elements a keyboard
 * cannot reach: axe cannot see Lit @click bindings, so this scan is the only
 * guard. The tag-extent search tracks brace depth and quote state so a ">"
 * inside a binding or a quoted attribute is never read as the tag close.
 */

private val A11Y_SKIP_DIRS: Set<String> = setOf(".git", "build", "coverage", "dist", "node_modules", "out", "target")
private val A11Y_SKIP_PARTS: Set<String> = setOf("e2e", "scripts", "stories", "test", "tests", "__tests__")
private val A11Y_SOURCE_ROOTS: List<String> = listOf("apps", "packages", "libs")

private val ELEMENT_START: Regex = Regex("<(?:div|span|li|tr|td|th|section|p)\\b", RegexOption.IGNORE_CASE)
private val POINTER_HANDLER: Regex = Regex("@(?:click|pointerdown)\\s*=", RegexOption.IGNORE_CASE)
private val HAS_SEMANTICS: Regex = Regex("\\b(?:role|tabindex)\\s*=", RegexOption.IGNORE_CASE)
private val GUARD_BINDING: Regex = Regex(
    "@(?:click|pointerdown)\\s*=\\s*\\$\\{\\s*(?:\\([^)]*\\)|[\\w$]+)\\s*=>\\s*[\\w$]+\\.stopPropagation\\(\\)\\s*\\}",
    RegexOption.IGNORE_CASE,
)
private val HANDLER_ATTR: Regex = Regex("@(?:click|pointerdown)\\s*=", RegexOption.IGNORE_CASE)
private val SUPPRESSED: Regex = Regex("pointer-only\\s*:\\s*\\S*[A-Za-z]{3}", RegexOption.IGNORE_CASE)
private val COMMENT_LINE: Regex = Regex("^\\s*(?://|<!--|--!?>)")

const val A11Y_MIN_FILES = 40
private const val A11Y_MAX_TAG_LENGTH = 4000

/** (path, text) for every non-test component source file under the source roots. */
internal fun a11ySourceFiles(root: java.io.File): List<Pair<java.io.File, String>> {
    val out = mutableListOf<Pair<java.io.File, String>>()
    for (rootName in A11Y_SOURCE_ROOTS) {
        val dir = java.io.File(root, rootName)
        if (!dir.isDirectory) continue
        dir.walkTopDown()
            .onEnter { entry -> entry == dir || !entry.isDirectory || entry.name !in A11Y_SKIP_DIRS + A11Y_SKIP_PARTS }
            .filter { it.isFile && it.name.endsWith(".ts") }
            .forEach { path ->
                val parts = path.relativeTo(root).path.split(java.io.File.separatorChar)
                if (parts.any { it in A11Y_SKIP_DIRS || it in A11Y_SKIP_PARTS }) return@forEach
                if (path.name.endsWith(".d.ts") || ".test." in path.name) return@forEach
                out.add(path to path.readText())
            }
    }
    return out
}

internal fun a11yElementStartFinds(text: String): List<MatchResult> = ELEMENT_START.findAll(text).toList()

/** Index just past the ">" closing the tag opening at [start], or -1 when none closes within bounds. */
internal fun a11yTagEnd(text: String, start: Int): Int {
    var depth = 0
    var quote = '\u0000'
    var index = start + 1
    val limit = minOf(text.length, start + A11Y_MAX_TAG_LENGTH)
    while (index < limit) {
        val char = text[index]
        if (quote != '\u0000') {
            if (char == '\\') {
                index += 2
                continue
            }
            if (char == quote) quote = '\u0000'
        } else if (char == '"' || char == '\'') {
            quote = char
        } else if (char == '{') {
            depth++
        } else if (char == '}') {
            depth = maxOf(0, depth - 1)
        } else if (char == '>' && depth == 0) {
            return index + 1
        }
        index++
    }
    return -1
}

internal fun a11yIsReachable(tag: String): Boolean = HAS_SEMANTICS.containsMatchIn(tag)

/** True when every pointer handler on the tag merely stops propagation. */
internal fun a11yIsOnlyGuards(tag: String): Boolean {
    val handlers = HANDLER_ATTR.findAll(tag).toList()
    if (handlers.isEmpty()) return false
    return handlers.all { match ->
        val rest = tag.substring(match.range.first)
        val found = GUARD_BINDING.find(rest)
        found != null && found.range.first == 0
    }
}

internal fun a11yIsSuppressed(text: String, index: Int): Boolean {
    val start = text.lastIndexOf('\n', index - 1) + 1
    var end = text.indexOf('\n', index)
    if (end < 0) end = text.length
    if (SUPPRESSED.containsMatchIn(text.substring(start, end))) return true

    val before = text.substring(0, start)
    val tail = before.trimEnd()
    if (tail.endsWith("-->") || tail.endsWith("<!--")) {
        val openAt = before.lastIndexOf("<!--")
        if (openAt >= 0) return SUPPRESSED.containsMatchIn(before.substring(openAt))
    }

    var prevEnd = before.lastIndexOf('\n')
    while (prevEnd > 0) {
        val prevStart = before.lastIndexOf('\n', prevEnd - 1) + 1
        if (prevStart >= prevEnd) break
        val line = before.substring(prevStart, prevEnd)
        if (!COMMENT_LINE.containsMatchIn(line)) break
        if (SUPPRESSED.containsMatchIn(line)) return true
        prevEnd = before.lastIndexOf('\n', prevStart - 1)
    }
    return false
}

/** One line per pointer handler on a static element with no role. */
internal fun a11yFindings(root: java.io.File, files: List<Pair<java.io.File, String>>): List<String> {
    val hits = mutableListOf<String>()
    for ((path, text) in files) {
        for (match in ELEMENT_START.findAll(text)) {
            val start = match.range.first
            val end = a11yTagEnd(text, start)
            val bounded = end >= 0
            val tag: String
            if (bounded) {
                tag = text.substring(start, end)
            } else {
                val lineEnd = text.indexOf('\n', start)
                tag = if (lineEnd > 0) text.substring(start, lineEnd) else text.substring(start)
            }
            if (bounded && !POINTER_HANDLER.containsMatchIn(tag)) continue
            if (bounded && a11yIsOnlyGuards(tag)) continue
            if (bounded && a11yIsReachable(tag)) continue
            if (a11yIsSuppressed(text, start)) continue
            val line = text.substring(0, start).count { it == '\n' } + 1
            val relative = path.relativeTo(root).invariantSeparatorsPath
            val snippet = tag.split(Regex("\\s+")).filter { it.isNotEmpty() }.joinToString(" ").take(100)
            hits.add("$relative:$line: $snippet")
        }
    }
    return hits
}
