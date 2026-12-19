package siloapi.topics

import java.io.Serializable
import java.util.UUID

data class TopicSignalId(var userId: UUID = UUID(0, 0), var topicKey: String = "") : Serializable {
    companion object {
        private const val serialVersionUID: Long = 1
    }
}
