package siloapi.topics

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import java.util.UUID
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class TopicStarterServiceTest {
    private val catalog: TopicCatalogService = mock()
    private val signals: UserTopicSignalRepo = mock()
    private val service = TopicStarterService(catalog, signals)
    private val userId: UUID = UUID.fromString("11111111-1111-1111-1111-111111111111")

    private fun topic(key: String, importance: Double, channel: String = ""): StarterTopicJson =
        StarterTopicJson(key, key, 2, 1, listOf("Title"), importance, channel)

    @Test
    fun handledTopicsAreExcludedForSignedInUser() {
        whenever(catalog.topics()).thenReturn(listOf(topic("word:ocean", 2.0), topic("word:market", 4.0)))
        whenever(signals.findHandledTopicKeys(userId)).thenReturn(listOf("word:ocean"))
        service.randomProvider = { Random(7) }

        val result = service.starter(userId, 10)

        assertEquals(listOf("word:market"), result.map { it.topicKey })
    }

    @Test
    fun publicStarterKeepsAllTopics() {
        whenever(catalog.topics()).thenReturn(listOf(topic("word:ocean", 2.0), topic("word:market", 4.0)))
        service.randomProvider = { Random(7) }

        val result = service.starter(null, 10)

        assertEquals(setOf("word:ocean", "word:market"), result.map { it.topicKey }.toSet())
    }

    @Test
    fun weightedShuffleTendsToPutImportantTopicFirst() {
        val high = topic("word:major", 10.0)
        val low = topic("word:minor", 1.0)
        var highFirst = 0
        for (seed in 1..200) {
            val ordered = service.weightedShuffle(listOf(low, high), 2, Random(seed))
            if (ordered.first().topicKey == "word:major") highFirst++
        }
        assertTrue(highFirst > 150, "high importance should usually lead, got $highFirst")
    }

    @Test
    fun weightedShuffleCapsOneChannelAndFillsOverflow() {
        val sameChannel = (1..6).map { topic("word:channel$it", 10.0 - it, "one.test") }
        val other = topic("word:other", 1.0, "two.test")
        val capped = service.weightedShuffle(sameChannel, 4, Random(3))
        assertEquals(4, capped.size)
        assertEquals(4, capped.count { it.channel == "one.test" })
        val withOther = service.weightedShuffle(sameChannel + other, 6, Random(3))
        assertEquals(6, withOther.size)
        assertTrue(withOther.take(4).all { it.channel == "one.test" })
        assertEquals("two.test", withOther[4].channel)
        assertTrue(withOther.none { it.topicKey == "word:other" && withOther.indexOf(it) < 4 })
    }

    @Test
    fun weightedShuffleRespectsLimitAndEmptyInput() {
        val topics = listOf(topic("a", 1.0), topic("b", 2.0), topic("c", 3.0))
        assertEquals(2, service.weightedShuffle(topics, 2, Random(1)).size)
        assertEquals(emptyList(), service.weightedShuffle(emptyList(), 5, Random(1)))
        assertEquals(emptyList(), service.weightedShuffle(topics, 0, Random(1)))
    }
}
