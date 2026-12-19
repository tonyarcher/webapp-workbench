package siloapi.topics

import com.fasterxml.jackson.annotation.JsonIgnore
import com.fasterxml.jackson.annotation.JsonIgnoreProperties
import java.time.Instant

data class StarterTopicJson(
    val topicKey: String,
    val label: String,
    val articleCount: Int,
    val sourceCount: Int,
    val sampleTitles: List<String>,
    val importance: Double,
    /** Internal diversity channel; never part of the starter wire shape. */
    @get:JsonIgnore
    val channel: String = "",
)

@JsonIgnoreProperties(ignoreUnknown = true)
data class TopicSignalInput(
    val topicKey: String = "",
    val label: String = "",
    val volume: String = "",
    val framing: String = "any",
)

data class TopicSignalJson(
    val topicKey: String,
    val label: String,
    val volume: String,
    val framing: String,
    val handledAt: Instant,
    val updatedAt: Instant,
)
