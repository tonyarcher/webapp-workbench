package timesupapi.newsletter

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.platform.ApiException
import java.security.SecureRandom
import java.time.Instant
import java.util.Base64
import java.util.UUID

private const val TOKEN_BYTES = 32

/** Per-user inbound address credentials: create once (token shown once),
 *  regenerate to rotate, disable to cut off the forwarding rule. */
@Service
class NewsletterAddressService(
    private val addresses: NewsletterAddressRepo,
    private val senders: NewsletterSenderRepo,
) {
    internal var clock: () -> Instant = { Instant.now() }

    @Transactional
    fun addressFor(userId: UUID): NewsletterAddressJson {
        val existing = addresses.findByUserId(userId)
        if (existing != null) return existing.toJson(pendingCountFor(userId))
        val token = newToken()
        val saved = addresses.save(
            NewsletterAddressEntity(userId = userId, tokenHash = sha256Hex(token), enabled = true),
        )
        return saved.toJson(pendingCountFor(userId), token)
    }

    @Transactional
    fun regenerate(userId: UUID): NewsletterAddressJson {
        val current = addressFor(userId)
        val token = newToken()
        val entity = addresses.findByUserId(userId) ?: throw ApiException(HttpStatus.NOT_FOUND, "not found")
        entity.tokenHash = sha256Hex(token)
        entity.enabled = true
        entity.updatedAt = clock()
        addresses.save(entity)
        return entity.toJson(current.pendingCount, token)
    }

    @Transactional
    fun disable(userId: UUID) {
        val entity = addresses.findByUserId(userId) ?: return
        entity.enabled = false
        entity.updatedAt = clock()
        addresses.save(entity)
    }

    private fun pendingCountFor(userId: UUID): Long = senders.findByUserIdOrderByLastSeenAtDesc(userId).count {
        it.status == NewsletterSenderEntity.STATUS_PENDING
    }.toLong()

    private fun NewsletterAddressEntity.toJson(count: Long, token: String? = null): NewsletterAddressJson {
        val path = if (token != null) "/newsletter/inbound/$token" else null
        return NewsletterAddressJson(enabled = enabled, inboundPath = path, token = token, pendingCount = count)
    }
}

private fun newToken(): String {
    val bytes = ByteArray(TOKEN_BYTES)
    SecureRandom().nextBytes(bytes)
    return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
}
