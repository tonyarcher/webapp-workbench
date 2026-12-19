package siloapi.topics

import org.springframework.stereotype.Service
import java.util.UUID
import kotlin.math.ln
import kotlin.random.Random

private const val MIN_RANDOM = 1e-12
private const val MIN_WEIGHT = 0.1
private const val TEMPERATURE = 2.0
private const val MAX_PER_CHANNEL = 4

/**
 * Weighted shuffle over the topic catalog: important topics tend to rise to
 * the top, while each call varies the order like salad dressing. Handled topics
 * are left out for a signed-in user.
 */
@Service
class TopicStarterService(private val catalog: TopicCatalogService, private val signals: UserTopicSignalRepo) {
    internal var randomProvider: () -> Random = { Random.Default }

    fun starter(userId: UUID?, limit: Int): List<StarterTopicJson> {
        val handled = userId?.let { signals.findHandledTopicKeys(it).toSet() } ?: emptySet()
        val available = catalog.topics().filter { it.topicKey !in handled }
        return weightedShuffle(available, limit, randomProvider())
    }

    internal fun weightedShuffle(topics: List<StarterTopicJson>, limit: Int, random: Random): List<StarterTopicJson> {
        if (topics.isEmpty() || limit <= 0) return emptyList()
        val raced = race(topics, random)
        val picked = mutableListOf<StarterTopicJson>()
        val perChannel = mutableMapOf<String, Int>()
        val overflow = mutableListOf<StarterTopicJson>()
        for (topic in raced) {
            if (isCapped(topic, perChannel)) {
                overflow.add(topic)
                continue
            }
            countChannel(topic, perChannel)
            picked.add(topic)
            if (picked.size == limit) return picked
        }
        // Fill any remaining slots if a small catalog was mostly one channel.
        val remaining = limit - picked.size
        if (remaining > 0) picked.addAll(overflow.take(remaining))
        return picked
    }

    private fun race(topics: List<StarterTopicJson>, random: Random): List<StarterTopicJson> = topics.map { topic ->
        val weight = topic.importance.coerceAtLeast(MIN_WEIGHT).let { Math.pow(it, TEMPERATURE) }
        val roll = random.nextDouble().coerceAtLeast(MIN_RANDOM)
        topic to (-ln(roll) / weight)
    }.sortedBy { it.second }.map { it.first }

    private fun isCapped(topic: StarterTopicJson, perChannel: Map<String, Int>): Boolean =
        topic.channel.isNotBlank() && (perChannel[topic.channel] ?: 0) >= MAX_PER_CHANNEL

    private fun countChannel(topic: StarterTopicJson, perChannel: MutableMap<String, Int>) {
        if (topic.channel.isNotBlank()) perChannel[topic.channel] = (perChannel[topic.channel] ?: 0) + 1
    }
}
