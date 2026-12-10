package timesupapi.newsletter

import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.HttpStatus
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionEntity
import timesupapi.feeds.SubscriptionRepo
import timesupapi.platform.ApiException
import java.time.Instant
import java.util.UUID

internal const val FEED_KIND = "newsletter"

/** Synthetic per-sender feeds: one row per (user, sender email), addressed as
 *  newsletter:<userId>:<email>, never polled (mail is pushed in). Per-user
 *  because inbound mail is per-recipient: a token holder must never be able
 *  to publish into another user's subscribed feed. */
class NewsletterFeedFactory(private val feeds: FeedRepo, private val subscriptions: SubscriptionRepo) {
    internal var clock: () -> Instant = { Instant.now() }

    fun feedFor(sender: NewsletterSenderEntity): FeedEntity {
        val xmlUrl = "$FEED_KIND:${sender.userId}:${sender.email}"
        val existing = feeds.findByXmlUrl(xmlUrl)
        if (existing != null) return existing
        val created = FeedEntity(
            xmlUrl = xmlUrl,
            siteUrl = null,
            title = sender.displayName?.ifBlank { null } ?: sender.email,
            sourceKind = FEED_KIND,
            addedAt = clock(),
        )
        return try {
            feeds.save(created)
        } catch (_: DataIntegrityViolationException) {
            feeds.findByXmlUrl(xmlUrl) ?: throw ApiException(HttpStatus.CONFLICT, "feed exists")
        }
    }

    fun subscribe(userId: UUID, feed: FeedEntity) {
        val feedId = feed.id ?: return
        if (!subscriptions.existsByUserIdAndFeedId(userId, feedId)) {
            subscriptions.save(SubscriptionEntity(userId = userId, feedId = feedId))
        }
    }

    fun unsubscribe(userId: UUID, sender: NewsletterSenderEntity) {
        val feedId = feeds.findByXmlUrl("$FEED_KIND:${sender.userId}:${sender.email}")?.id ?: return
        subscriptions.deleteByUserIdAndFeedId(userId, feedId)
    }
}
