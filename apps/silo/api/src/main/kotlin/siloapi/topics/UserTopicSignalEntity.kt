package siloapi.topics

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.IdClass
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "user_topic_signals")
@IdClass(TopicSignalId::class)
class UserTopicSignalEntity(
    @Id
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    @Id
    @Column(name = "topic_key", nullable = false, length = 255)
    var topicKey: String = "",
    @Column(nullable = false, length = 255)
    var label: String = "",
    @Column(nullable = false, length = 16)
    var volume: String = "neutral",
    @Column(nullable = false, length = 16)
    var framing: String = "any",
    @Column(name = "handled_at", nullable = false)
    var handledAt: Instant = Instant.now(),
    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant = Instant.now(),
)
