package siloapi.contracts

import java.io.File
import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ContractFixturesTest {
    @Test
    fun `pick fixture has required keys and no forbidden body fields`() {
        val pick = read("pick.json")
        val forbidden = listOf("summary", "excerpt", "body", "content", "html", "description")
        for (key in forbidden) assertFalse(pick.contains("\"$key\""), "pick must not contain $key")
        for (key in listOf("id", "feedId", "title", "link", "domain", "publishedAt", "score", "reasons")) {
            assertTrue(pick.contains("\"$key\""), "pick missing $key")
        }
    }

    @Test
    fun `feedback fixture contains no titles or urls`() {
        val feedback = read("feedback.json")
        for (key in listOf("title", "url", "body", "summary", "excerpt", "content")) {
            assertFalse(feedback.contains("\"$key\""), "feedback must not contain $key")
        }
    }

    private fun read(name: String): String {
        val file = generateSequence(File(".").absoluteFile) { it.parentFile }
            .take(10)
            .map { File(it, "apps/silo/contracts/$name") }
            .firstOrNull { it.isFile }
            ?: File("apps/silo/contracts/$name")
        return file.readText()
    }
}
