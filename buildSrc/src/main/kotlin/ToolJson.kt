package workbench

/*
 * Deterministic JSON writing shared by the ported maintenance tools.
 * Matches Python json.dumps(value, indent=2, sort_keys=True): two-space
 * indentation, sorted object keys, ASCII-escaped strings, and no trailing
 * newline (callers add one when the format needs it).
 */

internal fun jsonDumps(value: Any?, indentWidth: Int = 2): String {
    val out = StringBuilder()
    appendJson(out, value, 0, indentWidth)
    return out.toString()
}

internal fun parseJson(text: String): Any? = groovy.json.JsonSlurper().parseText(text)

internal fun parseJsonObject(text: String): Map<*, *>? = parseJson(text) as? Map<*, *>

private fun appendJson(out: StringBuilder, value: Any?, depth: Int, indentWidth: Int) {
    when (value) {
        null -> out.append("null")
        is Boolean -> out.append(if (value) "true" else "false")
        is Number -> out.append(value.toString())
        is String -> out.append(quoteJson(value))
        is Map<*, *> -> appendObject(out, value, depth, indentWidth)
        is Iterable<*> -> appendArray(out, value, depth, indentWidth)
        is Array<*> -> appendArray(out, value.asList(), depth, indentWidth)
        else -> error("cannot serialize ${value::class.java.name} to JSON")
    }
}

private fun appendObject(out: StringBuilder, value: Map<*, *>, depth: Int, indentWidth: Int) {
    val entries = value.entries.map { it.key.toString() to it.value }.sortedBy { it.first }
    if (entries.isEmpty()) {
        out.append("{}")
        return
    }
    out.append("{\n")
    val pad = " ".repeat((depth + 1) * indentWidth)
    val closePad = " ".repeat(depth * indentWidth)
    entries.forEachIndexed { index, (key, item) ->
        out.append(pad).append(quoteJson(key)).append(": ")
        appendJson(out, item, depth + 1, indentWidth)
        if (index != entries.lastIndex) out.append(',')
        out.append('\n')
    }
    out.append(closePad).append('}')
}

private fun appendArray(out: StringBuilder, values: Iterable<*>, depth: Int, indentWidth: Int) {
    val items = values.toList()
    if (items.isEmpty()) {
        out.append("[]")
        return
    }
    out.append("[\n")
    val pad = " ".repeat((depth + 1) * indentWidth)
    val closePad = " ".repeat(depth * indentWidth)
    items.forEachIndexed { index, item ->
        out.append(pad)
        appendJson(out, item, depth + 1, indentWidth)
        if (index != items.lastIndex) out.append(',')
        out.append('\n')
    }
    out.append(closePad).append(']')
}

private fun quoteJson(text: String): String {
    val out = StringBuilder("\"")
    var i = 0
    while (i < text.length) {
        val c = text[i]
        when {
            c == '"' -> out.append("\\\"")

            c == '\\' -> out.append("\\\\")

            c == '\b' -> out.append("\\b")

            c == '\u000C' -> out.append("\\f")

            c == '\n' -> out.append("\\n")

            c == '\r' -> out.append("\\r")

            c == '\t' -> out.append("\\t")

            c.code < 0x20 -> out.append(unicodeEscape(c.code))

            c.code <= 0x7e -> out.append(c)

            Character.isHighSurrogate(c) && i + 1 < text.length && Character.isLowSurrogate(text[i + 1]) -> {
                out.append(unicodeEscape(Character.toCodePoint(c, text[i + 1])))
                i++
            }

            else -> out.append(unicodeEscape(c.code))
        }
        i++
    }
    return out.append('"').toString()
}

private fun unicodeEscape(code: Int): String {
    if (code <= 0xFFFF) return "\\u" + code.toString(16).padStart(4, '0')
    val value = code - 0x10000
    val high = 0xD800 + (value shr 10)
    val low = 0xDC00 + (value and 0x3FF)
    return "\\u" + high.toString(16).padStart(4, '0') + "\\u" + low.toString(16).padStart(4, '0')
}
