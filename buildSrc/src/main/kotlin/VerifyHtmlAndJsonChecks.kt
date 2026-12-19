package workbench

/**
 * Blank out JSONC comments, keeping every line and column where it was.
 * Tracks string context (with backslash escapes) so comment markers inside
 * strings (a URL, or a glob ending in star-slash) survive untouched.
 */
internal fun stripJsonc(text: String): String {
    val out = StringBuilder(text.length)
    var index = 0
    var inString = false
    var escaped = false
    while (index < text.length) {
        val char = text[index]
        val next = if (index + 1 < text.length) text[index + 1] else '\u0000'
        if (inString) {
            out.append(char)
            if (escaped) {
                escaped = false
            } else if (char == '\\') {
                escaped = true
            } else if (char == '"') {
                inString = false
            }
            index++
            continue
        }
        if (char == '"') {
            inString = true
            out.append(char)
            index++
            continue
        }
        if (char == '/' && next == '/') {
            while (index < text.length && text[index] != '\n') {
                out.append(' ')
                index++
            }
            continue
        }
        if (char == '/' && next == '*') {
            index += 2
            out.append("  ")
            while (index < text.length) {
                if (text[index] == '*' && index + 1 < text.length && text[index + 1] == '/') {
                    out.append("  ")
                    index += 2
                    break
                }
                out.append(if (text[index] == '\n') '\n' else ' ')
                index++
            }
            continue
        }
        out.append(char)
        index++
    }
    return out.toString()
}

/**
 * Strict JSON validation with Python-style positions ("line L column C: ...").
 * Groovy's JsonSlurper accepts trailing commas, which json.loads rejects, so
 * the oxlint-config check cannot rely on it. Grammar: value = object, array,
 * string, number, true, false, null; nothing may follow the top-level value.
 */
private class StrictJsonParser(private val text: String) {
    private var index = 0

    private fun position(): Pair<Int, Int> {
        var line = 1
        var column = 1
        for (i in 0 until index) {
            if (text[i] == '\n') {
                line++
                column = 1
            } else {
                column++
            }
        }
        return line to column
    }

    private fun fail(message: String): IllegalArgumentException {
        val (line, column) = position()
        return IllegalArgumentException("line $line column $column: $message")
    }

    private fun skipWhitespace() {
        while (index < text.length && text[index] in " \t\r\n") index++
    }

    private fun peek(): Char = if (index < text.length) text[index] else '\u0000'

    fun parse(): String? = try {
        skipWhitespace()
        parseValue()
        skipWhitespace()
        if (index != text.length) throw fail("Extra data")
        null
    } catch (error: IllegalArgumentException) {
        error.message
    }

    private fun parseValue() {
        when (peek()) {
            '{' -> parseObject()
            '[' -> parseArray()
            '"' -> parseString()
            't' -> parseLiteral("true")
            'f' -> parseLiteral("false")
            'n' -> parseLiteral("null")
            else -> parseNumber()
        }
    }

    private fun parseLiteral(word: String) {
        if (!text.regionMatches(index, word, 0, word.length)) throw fail("Expecting value")
        index += word.length
    }

    private fun expect(char: Char, message: String) {
        if (peek() != char) throw fail(message)
        index++
    }

    private fun parseObject() {
        expect('{', "Expecting '{'")
        skipWhitespace()
        if (peek() == '}') {
            index++
            return
        }
        while (true) {
            skipWhitespace()
            if (peek() != '"') throw fail("Expecting property name enclosed in double quotes")
            parseString()
            skipWhitespace()
            expect(':', "Expecting ':' delimiter")
            skipWhitespace()
            parseValue()
            skipWhitespace()
            when (peek()) {
                ',' -> index++

                '}' -> {
                    index++
                    return
                }

                else -> throw fail("Expecting ',' delimiter")
            }
        }
    }

    private fun parseArray() {
        expect('[', "Expecting '['")
        skipWhitespace()
        if (peek() == ']') {
            index++
            return
        }
        while (true) {
            skipWhitespace()
            parseValue()
            skipWhitespace()
            when (peek()) {
                ',' -> index++

                ']' -> {
                    index++
                    return
                }

                else -> throw fail("Expecting ',' delimiter")
            }
        }
    }

    private fun parseString() {
        expect('"', "Expecting string")
        while (index < text.length) {
            val char = text[index]
            when (char) {
                '"' -> {
                    index++
                    return
                }

                '\\' -> {
                    index++
                    if (index >= text.length) throw fail("Unterminated string starting at")
                    val esc = text[index]
                    if (esc == 'u') {
                        val hexEnd = index + 5
                        if (hexEnd > text.length ||
                            !text.substring(index + 1, hexEnd).all {
                                it.isDigit() || it in 'a'..'f' || it in 'A'..'F'
                            }
                        ) {
                            throw fail("Invalid unicode escape")
                        }
                        index = hexEnd
                    } else if (esc in "\"\\/bfnrt") {
                        index++
                    } else {
                        throw fail("Invalid escape")
                    }
                }

                '\n', '\r' -> throw fail("Unterminated string starting at")

                else -> {
                    if (char.code < 0x20) throw fail("Invalid control character at")
                    index++
                }
            }
        }
        throw fail("Unterminated string starting at")
    }

    private fun parseNumber() {
        val start = index
        if (peek() == '-') index++
        if (peek() == '0') {
            index++
        } else if (peek() in '1'..'9') {
            while (peek().isDigit()) index++
        } else {
            throw fail("Expecting value")
        }
        if (peek() == '.') {
            index++
            if (!peek().isDigit()) throw fail("Expecting digit after decimal point")
            while (peek().isDigit()) index++
        }
        if (peek() == 'e' || peek() == 'E') {
            index++
            if (peek() == '+' || peek() == '-') index++
            if (!peek().isDigit()) throw fail("Expecting digit in exponent")
            while (peek().isDigit()) index++
        }
        if (index == start) throw fail("Expecting value")
    }
}

internal fun strictJsonError(text: String): String? = StrictJsonParser(text).parse()

internal fun lintConfigErrors(root: java.io.File, files: List<java.io.File>): List<Pair<String, String>> {
    val errors = mutableListOf<Pair<String, String>>()
    for (path in files) {
        if (path.name !in LINT_CONFIGS) continue
        val relative = try {
            path.relativeTo(root).invariantSeparatorsPath
        } catch (_: IllegalArgumentException) {
            path.absolutePath
        }
        val text = try {
            path.readText()
        } catch (error: Exception) {
            errors.add(relative to error.message.orEmpty())
            continue
        }
        val parseError = strictJsonError(stripJsonc(text))
        if (parseError != null) errors.add(relative to parseError)
    }
    return errors
}

/** Lines opening a _blank anchor without rel=noopener on the same line. */
internal fun targetBlankViolations(root: java.io.File, files: List<java.io.File>): List<Pair<String, Int>> {
    val violations = mutableListOf<Pair<String, Int>>()
    for (path in files) {
        if (suffixOf(path) !in setOf(".ts", ".tsx", ".js", ".html")) continue
        val relative = relativePosix(root, path) ?: continue
        val lines = path.readLines()
        lines.forEachIndexed { index, line ->
            val opensBlank = "target=\"_blank\"" in line || "target='_blank'" in line
            if (!opensBlank) return@forEachIndexed
            val window = lines.subList(maxOf(0, index - 1), minOf(lines.size, index + 4)).joinToString("\n")
            if ("noopener" !in window) {
                violations.add(relative to (index + 1))
            }
        }
    }
    return violations.sortedBy { it.first }
}

/** Lines with an unsafeHTML(...) call and no sanitized:/generated: note within the 4 lines above. */
internal fun unsafeHtmlViolations(root: java.io.File, files: List<java.io.File>): List<Pair<String, Int>> {
    val pattern = Regex("unsafeHTML\\s*\\(")
    val violations = mutableListOf<Pair<String, Int>>()
    for (path in files) {
        if (suffixOf(path) !in setOf(".ts", ".tsx", ".js")) continue
        val relative = relativePosix(root, path) ?: continue
        val lines = path.readLines()
        for ((index, line) in lines.withIndex()) {
            if (!pattern.containsMatchIn(line)) continue
            val window = lines.subList(maxOf(0, index - 4), index + 1).joinToString("\n")
            if ("sanitized:" !in window && "generated:" !in window) {
                violations.add(relative to (index + 1))
            }
        }
    }
    return violations.sortedBy { it.first }
}
