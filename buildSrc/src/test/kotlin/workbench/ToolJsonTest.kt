package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class ToolJsonTest {
    @Test
    fun sortsObjectKeysAndIndentsTwoSpaces() {
        val value = linkedMapOf("b" to 1, "a" to listOf(true, null, "x"))
        val expected = "{\n  \"a\": [\n    true,\n    null,\n    \"x\"\n  ],\n  \"b\": 1\n}"
        assertEquals(expected, jsonDumps(value))
    }

    @Test
    fun escapesStringsLikePythonAsciiJson() {
        assertEquals("\"a\\\"b\\\\c\\n\\t\\u0001\\u00e9\"", jsonDumps("a\"b\\c\n\t\u0001é"))
    }

    @Test
    fun emptyContainersStayInline() {
        assertEquals(
            "{\n  \"a\": {},\n  \"b\": []\n}",
            jsonDumps(
                linkedMapOf(
                    "a" to emptyMap<String, Any>(),
                    "b" to emptyList<Any>(),
                ),
            ),
        )
    }

    @Test
    fun rejectsUnknownValue() {
        assertFailsWith<IllegalStateException> { jsonDumps(Any()) }
    }

    @Test
    fun parseRoundTrip() {
        val parsed = parseJsonObject("{\"b\": [1, true], \"a\": null}")
        assertEquals(mapOf("b" to listOf(1, true), "a" to null), parsed)
    }
}
