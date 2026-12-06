package timesupapi.facets
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.time.Instant
import java.util.UUID

class FacetComputeTest {
    private val feed1 = UUID.randomUUID()
    private val feed2 = UUID.randomUUID()
    private val folder1 = UUID.randomUUID()
    private val now: Instant = Instant.parse("2026-12-05T12:00:00Z")

    private fun row(
        id: String,
        feedId: UUID = feed1,
        author: String? = "Ada",
        at: Instant = now,
        image: Boolean = true,
        popularity: Float = 0f,
        excerptLength: Int = 100,
        starred: Boolean = false,
        read: Boolean = false,
    ) = FacetScanRow(id, feedId, author, at, image, popularity, excerptLength, starred, read)

    private fun dimension(rows: List<FacetScanRow>, key: String) = FacetCompute.compute(
        rows,
        mapOf("phrase:airbus a350" to 3L, "link:https://x.example/story" to 1L),
        mapOf(feed1 to "Feed One", feed2 to "Feed Two"),
        mapOf(folder1 to "Energy"),
        mapOf(feed1 to listOf(folder1)),
        now,
    ).first { it.key == key }

    @Test
    fun feedFolderAuthorCounts() {
        val rows = listOf(row("a1"), row("a2"), row("a3", feedId = feed2, author = "Ben"))
        assertEquals("Feed One", dimension(rows, "feed").values[0].label)
        assertEquals(2, dimension(rows, "feed").values[0].count)
        assertEquals("Energy", dimension(rows, "folder").values.single().label)
        assertEquals(2, dimension(rows, "folder").values.single().count)
        assertEquals("Ada", dimension(rows, "author").values[0].label)
        assertEquals(2, dimension(rows, "author").values[0].count)
    }

    @Test
    fun topicLabelsStripPrefixes() {
        val topic = dimension(listOf(row("a1")), "topic")
        assertEquals("airbus a350", topic.values[0].label)
        assertEquals("phrase:airbus a350", topic.values[0].value)
        assertEquals(3, topic.values[0].count)
    }

    @Test
    fun dateBucketsAreExclusive() {
        val rows = listOf(
            row("today", at = Instant.parse("2026-12-05T01:00:00Z")),
            row("week", at = Instant.parse("2026-12-01T01:00:00Z")),
            row("month", at = Instant.parse("2026-11-20T01:00:00Z")),
            row("older", at = Instant.parse("2026-01-01T01:00:00Z")),
        )
        val dates = dimension(rows, "date")
        assertEquals(listOf(1, 1, 1, 1), dates.values.map { it.count })
        assertEquals(listOf("today", "week", "month", "older"), dates.values.map { it.value })
    }

    @Test
    fun stateMediaSignalLengthCounts() {
        val rows = listOf(
            row("a1", image = true, popularity = 4f, excerptLength = 100, starred = true),
            row("a2", image = false, popularity = 0f, excerptLength = 2000, read = true),
            row("a3", image = false, popularity = 5f, excerptLength = 9000),
        )
        assertEquals(1, dimension(rows, "state").values.first { it.value == "starred" }.count)
        assertEquals(2, dimension(rows, "state").values.first { it.value == "unread" }.count)
        assertEquals(1, dimension(rows, "media").values.single().count)
        assertEquals(2, dimension(rows, "signal").values.single().count)
        assertEquals(listOf(1, 1, 1), dimension(rows, "length").values.map { it.count })
    }

    @Test
    fun emptyRowsStillShapeAllDimensions() {
        val dims = FacetCompute.compute(emptyList(), emptyMap(), emptyMap(), emptyMap(), emptyMap(), now)
        assertEquals(9, dims.size)
        assertEquals(0, dims.first { it.key == "date" }.values[0].count)
    }

    @Test
    fun missingTitlesAndBlankAuthors() {
        val orphan = UUID.randomUUID()
        val rows = listOf(
            row("a1", feedId = orphan, author = null),
            row("a2", feedId = orphan, author = "  "),
        )
        val feeds = dimension(rows, "feed")
        assertEquals(orphan.toString(), feeds.values.single().label)
        assertTrue(dimension(rows, "author").values.isEmpty())
    }
}
