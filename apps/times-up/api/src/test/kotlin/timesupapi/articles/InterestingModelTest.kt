package timesupapi.articles

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import kotlin.test.assertEquals

/** The shared fixture is also asserted by the TypeScript smoke, so the two models cannot drift. */
class InterestingModelTest {
    private val fixture: JsonNode = ObjectMapper().readTree(fixturePath().toFile())

    @Test
    fun tokenizesTitles() {
        for (case in fixture["tokenCases"]) {
            val expected = case["words"].map { it.asText() }
            assertEquals(expected, extractWords(case["title"].asText()), case["title"].asText())
        }
    }

    @Test
    fun scoresTitles() {
        for (case in fixture["scoreCases"]) {
            val wordMap = case["wordMap"].properties().associate { it.key to it.value.asDouble() }
            val actual = interestingScore(case["title"].asText(), wordMap)
            assertEquals(case["score"].asDouble(), actual, 1e-9, case["id"].asText())
        }
    }

    @Test
    fun selectsInterestingRows() {
        for (case in fixture["selectionCases"]) {
            val items = case["articles"].map { InterestingItem(it["id"].asText(), it["title"].asText()) }
            val wordMap = case["wordMap"].properties().associate { it.key to it.value.asDouble() }
            val actual = selectInteresting(items, wordMap, case["strictness"].asDouble()).map { it.id }
            assertEquals(case["expectedIds"].map { it.asText() }, actual, case["name"].asText())
        }
    }

    @Test
    fun clampsStrictness() {
        for (case in fixture["clampCases"]) {
            assertEquals(case["expected"].asInt(), clampInterestingStrictness(case["input"].asDouble()))
        }
    }

    private fun fixturePath(): Path {
        var dir = Path.of("").toAbsolutePath()
        while (dir.parent != null) {
            val candidate = dir.resolve("apps/times-up/contracts/interesting-model.json")
            if (Files.exists(candidate)) return candidate
            dir = dir.parent
        }
        error("interesting-model.json not found")
    }
}
