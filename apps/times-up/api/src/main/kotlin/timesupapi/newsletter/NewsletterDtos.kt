package timesupapi.newsletter

import java.time.Instant

data class InboundResult(val status: String)

data class NewsletterAddressJson(
    val enabled: Boolean,
    val inboundPath: String? = null,
    val token: String? = null,
    val pendingCount: Long = 0,
)

data class NewsletterSenderJson(
    val id: String,
    val email: String,
    val displayName: String?,
    val status: String,
    val firstSeenAt: Instant,
    val lastSeenAt: Instant,
)

fun NewsletterSenderEntity.toJson(): NewsletterSenderJson = NewsletterSenderJson(
    id = id?.toString().orEmpty(),
    email = email,
    displayName = displayName,
    status = status,
    firstSeenAt = firstSeenAt,
    lastSeenAt = lastSeenAt,
)
