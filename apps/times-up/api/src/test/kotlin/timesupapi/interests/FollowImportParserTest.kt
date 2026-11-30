package timesupapi.interests

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class FollowImportParserTest {
    @Test
    fun parseDedupesAndCounts() {
        val (report, labels) = FollowImportParser.parse(
            """
            grid storage
            Grid Storage

            junk line that is fine
            """.trimIndent(),
        )
        assertEquals(3, report.count)
        assertEquals(2, report.unique)
        assertEquals(1, report.duplicates)
        assertEquals(2, labels.size)
    }

    @Test
    fun parseQuarantinesJunk() {
        val (report, _) = FollowImportParser.parse("https://example.com/feed\ngrid storage")
        assertEquals(1, report.quarantined)
        assertTrue(report.quarantinedLabels.contains("https://example.com/feed"))
    }

    @Test
    fun parseQuarantinesHttp() {
        val (report, _) = FollowImportParser.parse("http://example.com/feed\ngrid storage")
        assertEquals(1, report.quarantined)
    }

    @Test
    fun parseQuarantinesLongLine() {
        val long = "a".repeat(250)
        val (report, _) = FollowImportParser.parse("$long\ngrid storage")
        assertEquals(1, report.quarantined)
    }

    @Test
    fun parseQuarantinesAllDigits() {
        val (report, _) = FollowImportParser.parse("12345\ngrid storage")
        assertEquals(1, report.quarantined)
    }

    @Test
    fun parseQuarantinesDigitSpace() {
        val (report, _) = FollowImportParser.parse("1 2 3\ngrid storage")
        assertEquals(1, report.quarantined)
    }

    @Test
    fun parseNfkcsAndCollapses() {
        val (report, labels) = FollowImportParser.parse("  Grid   Storage  \n")
        assertEquals(1, report.unique)
        assertEquals("Grid Storage", labels.first().display)
    }

    @Test
    fun parseCasefoldsUnicodeAndKeepsFirstDisplayLabel() {
        val (report, labels) = FollowImportParser.parse("Straße\nSTRASSE")
        assertEquals(1, report.unique)
        assertEquals(1, report.duplicates)
        assertEquals("strasse", labels.single().key)
        assertEquals("Straße", labels.single().display)
        assertEquals(2, labels.single().count)
    }

    @Test
    fun parseReportsQuarantineReasons() {
        val (report, _) = FollowImportParser.parse("https://example.com\n12345\n" + "a".repeat(201))
        assertEquals(3, report.quarantined)
        assertEquals(3, report.quarantinedRows.size)
        assertTrue(report.quarantinedRows.all { it.reason.isNotBlank() })
        assertTrue(report.quarantinedRows.any { it.reason.contains("URLs") })
        assertTrue(report.quarantinedRows.any { it.reason.contains("Digits") })
        assertTrue(report.quarantinedRows.any { it.reason.contains("200") })
    }

    @Test
    fun parseRealGoogleNewsExports() {
        val topics = exportFile("google-news-topics.txt").readText()
        val sources = exportFile("google-news-sources.txt").readText()
        val (topicReport, topicLabels) = FollowImportParser.parse(topics)
        val (sourceReport, sourceLabels) = FollowImportParser.parse(sources)
        assertTrue(topicReport.count > 1_000 && topicLabels.size > 1_000)
        assertTrue(sourceReport.count > 1_000 && sourceLabels.size > 1_000)
        assertTrue(topicLabels.any { it.display == "Wisconsin elections, 2018" })
        assertTrue(sourceLabels.any { it.display == "American Academy Of Family Physicians | AAFP" })
    }

    private fun exportFile(name: String): java.io.File {
        var dir = java.nio.file.Path.of("").toAbsolutePath()
        repeat(8) {
            val file = dir.resolve("google-news-export/$name").toFile()
            if (file.isFile) return file
            dir = dir.parent ?: error("Google News export fixture missing: $name")
        }
        error("Google News export fixture missing: $name")
    }

    @Test
    fun maximumImportParsesWithinOneSecond() {
        val text = (1..5000).joinToString("\n") { "topic $it" }
        val durations = (1..3).map {
            val started = System.nanoTime()
            FollowImportParser.parse(text)
            (System.nanoTime() - started) / 1_000_000L
        }
        assertTrue(durations.min() < 1_000L, "maximum import parse took " + durations.min() + "ms")
    }

    @Test
    fun parseCapsBatchAndQuarantineList() {
        val text = (1..5005).joinToString("\n") { "topic $it" }
        val (report, labels) = FollowImportParser.parse(text)
        assertEquals(5000, labels.size)
        val junk = (1..25).joinToString("\n") { "https://example.com/$it" }
        val (junkReport, _) = FollowImportParser.parse(junk)
        assertEquals(25, junkReport.quarantined)
        assertEquals(20, junkReport.quarantinedRows.size)
    }
}
