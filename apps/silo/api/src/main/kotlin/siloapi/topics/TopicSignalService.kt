package siloapi.topics

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import siloapi.web.ApiException
import java.time.Clock
import java.time.Instant
import java.util.UUID

internal const val MAX_TOPIC_SIGNALS_PER_USER = 200
private const val MAX_FIELD_CHARS = 255
private val VOLUMES = setOf("less", "neutral", "more", "mute")
private val FRAMINGS = setOf("supportive", "balanced", "opposing", "any")

/** Upserts compact per-user topic signals, capped and pruned per user. */
@Service
class TopicSignalService(private val signals: UserTopicSignalRepo) {
    internal var clock: Clock = Clock.systemUTC()

    @Transactional(readOnly = true)
    fun list(userId: UUID): List<TopicSignalJson> = signals.findByUserIdOrderByHandledAtDesc(userId).map { it.toJson() }

    @Transactional
    fun save(userId: UUID, input: TopicSignalInput): TopicSignalJson {
        val key = validatedKey(input.topicKey)
        val label = input.label.trim()
        validate(label, input.volume, input.framing)
        val now = Instant.now(clock)
        // Serialize saves for one user so concurrent writes cannot exceed the cap.
        signals.lockUserTopicSignals(userId)
        val existing = signals.findByUserIdAndTopicKey(userId, key)
        if (existing == null) pruneIfFull(userId)
        val entity = existing ?: UserTopicSignalEntity(userId = userId, topicKey = key)
        entity.label = label
        entity.volume = input.volume
        entity.framing = input.framing
        entity.handledAt = now
        entity.updatedAt = now
        return signals.save(entity).toJson()
    }

    @Transactional
    fun clear(userId: UUID, topicKey: String) {
        val key = validatedKey(topicKey)
        signals.deleteByUserIdAndTopicKey(userId, key)
    }

    private fun pruneIfFull(userId: UUID) {
        var count = signals.countByUserId(userId)
        while (count >= MAX_TOPIC_SIGNALS_PER_USER) {
            val oldest = signals.findFirstByUserIdOrderByUpdatedAtAsc(userId) ?: return
            signals.delete(oldest)
            count--
        }
    }

    private fun validatedKey(raw: String): String {
        val key = raw.trim()
        if (key.isEmpty() || key.length > MAX_FIELD_CHARS) badRequest("invalid topicKey")
        return key
    }

    private fun validate(label: String, volume: String, framing: String) {
        if (label.isEmpty() || label.length > MAX_FIELD_CHARS) badRequest("invalid label")
        if (volume !in VOLUMES) badRequest("invalid volume")
        if (framing !in FRAMINGS) badRequest("invalid framing")
    }

    private fun badRequest(message: String): Nothing = throw ApiException(HttpStatus.BAD_REQUEST, message)
}

private fun UserTopicSignalEntity.toJson(): TopicSignalJson =
    TopicSignalJson(topicKey, label, volume, framing, handledAt, updatedAt)
