package timesupapi.push
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.platform.ApiException
import java.net.URI
import java.util.UUID

@Service
class PushSubscriptionService(
    private val subscriptions: PushSubscriptionRepo,
    private val dispatcher: PushDispatcher,
) {
    /**
     * Upsert one device subscription by endpoint. The first subscription for a
     * reader seeds delivery baselines first, before the row exists: a dispatch
     * tick can only act for readers with a subscription, so seeding before the
     * save leaves no window where current counts look like fresh growth.
     */
    fun register(userId: UUID, body: PushSubscriptionBody) {
        val endpoint = body.endpoint?.trim().orEmpty()
        val p256dh = body.p256dh?.trim().orEmpty()
        val auth = body.auth?.trim().orEmpty()
        if (endpoint.isEmpty() || p256dh.isEmpty() || auth.isEmpty()) {
            throw ApiException(HttpStatus.BAD_REQUEST, "endpoint, p256dh and auth are required")
        }
        requirePublicHttpsEndpoint(endpoint)
        val existing = subscriptions.findByUserIdAndEndpoint(userId, endpoint)
        if (existing == null && subscriptions.findByUserId(userId).isEmpty()) {
            dispatcher.seedBaselines(userId)
        }
        saveSubscription(userId, endpoint, existing, p256dh, auth)
    }

    private fun saveSubscription(
        userId: UUID,
        endpoint: String,
        existing: PushSubscriptionEntity?,
        p256dh: String,
        auth: String,
    ) {
        val row = existing ?: PushSubscriptionEntity(userId = userId, endpoint = endpoint)
        row.p256dh = p256dh
        row.auth = auth
        try {
            subscriptions.save(row)
        } catch (err: DataIntegrityViolationException) {
            // A concurrent first-subscribe for the same device won the insert;
            // adopt its row and rotate the keys instead of failing the request.
            val raced = subscriptions.findByUserIdAndEndpoint(userId, endpoint) ?: throw err
            raced.p256dh = p256dh
            raced.auth = auth
            subscriptions.save(raced)
        }
    }

    fun remove(userId: UUID, body: PushSubscriptionBody) {
        val endpoint = body.endpoint?.trim().orEmpty()
        if (endpoint.isEmpty()) throw ApiException(HttpStatus.BAD_REQUEST, "endpoint is required")
        subscriptions.findByUserIdAndEndpoint(userId, endpoint)?.let { subscriptions.delete(it) }
    }

    /**
     * The sender POSTs to this URL, so it must be a public HTTPS push service,
     * never a LAN or loopback address a reader could aim at internal services.
     */
    private fun requirePublicHttpsEndpoint(endpoint: String) {
        val uri = runCatching { URI(endpoint) }.getOrNull()
        val host = uri?.host?.lowercase().orEmpty()
        if (uri?.scheme != "https" || host.isEmpty() || isBlockedHost(host)) {
            throw ApiException(HttpStatus.BAD_REQUEST, "endpoint must be a public https URL")
        }
    }

    private fun isBlockedHost(host: String): Boolean {
        val privatePrefixes = listOf(
            "127.", "10.", "192.168.", "169.254.",
            "172.16.", "172.17.", "172.18.", "172.19.",
            "172.2", "172.30.", "172.31.",
        )
        return host == "localhost" || host == "::1" || host == "[::1]" || privatePrefixes.any { host.startsWith(it) }
    }
}
