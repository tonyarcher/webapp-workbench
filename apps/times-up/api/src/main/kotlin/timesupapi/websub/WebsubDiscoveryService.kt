package timesupapi.websub

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.ParsedFeed
import java.security.SecureRandom
import java.time.Instant

private const val SECRET_BYTES = 32

/** 32 random bytes rendered as 64 hex characters. */
internal fun newWebsubSecret(random: SecureRandom = SecureRandom()): String {
    val bytes = ByteArray(SECRET_BYTES)
    random.nextBytes(bytes)
    return bytes.joinToString("") { "%02x".format(it) }
}

/** Records the hub/topic a feed advertises. The secret is minted once and never logged. */
@Service
class WebsubDiscoveryService(private val rows: WebsubRepo) {
    companion object {
        const val SECRET_HEX_CHARS = 64
    }

    @Transactional
    fun recordDiscovery(feed: FeedEntity, parsed: ParsedFeed): WebsubEntity? {
        val hub = parsed.hubUrl ?: return rows.findById(feed.id!!).orElse(null)
        val topic = parsed.selfUrl ?: feed.xmlUrl
        val inserted = rows.insertIfAbsent(feed.id!!, hub, topic, newWebsubSecret(), Instant.now())
        val row = rows.findById(feed.id!!).orElse(null) ?: return null
        return if (inserted == 0) refresh(row, hub, topic) else row
    }

    private fun refresh(existing: WebsubEntity, hub: String, topic: String): WebsubEntity {
        existing.hubUrl = hub
        existing.topicUrl = topic
        existing.updatedAt = Instant.now()
        return rows.save(existing)
    }
}
