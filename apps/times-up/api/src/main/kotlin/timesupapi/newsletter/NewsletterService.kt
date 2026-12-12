package timesupapi.newsletter

import org.springframework.http.HttpStatus
import org.springframework.http.HttpStatusCode
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.articles.ArticleMaintenanceRepo
import timesupapi.articles.ArticleRepo
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.ingest.PendingApply
import timesupapi.ingest.saveFeedItems
import timesupapi.platform.ApiException
import timesupapi.storage.BodyStore
import java.time.Instant
import java.util.UUID

private const val HTTP_TOO_LARGE = 413
private const val MAX_BODY_CHARS = 2_000_000
private const val MAX_SUBJECT_CHARS = 500

/**
 * Email-to-reader pipeline: tokenized per-user address, sender double-opt-in
 * (pending senders have a feed in the pool but no subscription, so their
 * articles never surface until approval), then the same shared save pipeline
 * as every other connector. Hardened receive surface: hashed capability
 * token, per-token hourly cap, strict size limits.
 */
@Service
class NewsletterService(
    private val addresses: NewsletterAddressRepo,
    private val senders: NewsletterSenderRepo,
    private val feeds: FeedRepo,
    private val subscriptions: SubscriptionRepo,
    private val articles: ArticleRepo,
    private val maintenance: ArticleMaintenanceRepo,
    private val pendingApply: PendingApply,
    private val bodyStore: BodyStore,
    private val rateLimiter: NewsletterRateLimiter,
    private val audit: timesupapi.policy.AuditService,
    private val policies: timesupapi.policy.SourcePolicyService,
    private val mirror: timesupapi.silo.SiloMirror,
) {
    private val factory = NewsletterFeedFactory(feeds, subscriptions)

    internal var clock: () -> Instant = { Instant.now() }
        set(value) {
            field = value
            factory.clock = value
            rateLimiter.clock = value
        }

    fun sendersFor(userId: UUID): List<NewsletterSenderJson> =
        senders.findByUserIdOrderByLastSeenAtDesc(userId).map { it.toJson() }

    @Transactional
    fun receive(token: String, mail: InboundMail): InboundResult {
        val address = addresses.findByTokenHash(sha256Hex(token))
        if (address == null || !address.enabled) throw ApiException(HttpStatus.NOT_FOUND, "not found")
        rateLimiter.check(address.id.toString())
        checkSize(mail)
        return route(address.userId, mail)
    }

    @Transactional
    fun approve(userId: UUID, senderId: UUID) {
        val sender = ownedSender(userId, senderId)
        policies.checkFollow(userId, "newsletter", sender.email.substringAfter('@'))
        sender.status = NewsletterSenderEntity.STATUS_APPROVED
        sender.lastSeenAt = clock()
        senders.save(sender)
        factory.subscribe(userId, factory.feedFor(sender))
        audit.record(userId, "newsletter.approve", sender.email)
    }

    @Transactional
    fun block(userId: UUID, senderId: UUID) {
        val sender = ownedSender(userId, senderId)
        sender.status = NewsletterSenderEntity.STATUS_BLOCKED
        sender.lastSeenAt = clock()
        senders.save(sender)
        factory.unsubscribe(userId, sender)
        audit.record(userId, "newsletter.block", sender.email)
    }

    private fun route(userId: UUID, mail: InboundMail): InboundResult {
        val email = senderEmailOf(mail)
        if (policies.isPaused(userId, "newsletter")) {
            audit.record(userId, "newsletter.paused", email)
            return InboundResult("paused")
        }
        val sender = senderFor(userId, mail, email)
        if (sender.status == NewsletterSenderEntity.STATUS_BLOCKED) {
            audit.record(userId, "newsletter.blocked", email)
            return InboundResult("blocked")
        }
        val feed = factory.feedFor(sender)
        val approved = sender.status == NewsletterSenderEntity.STATUS_APPROVED
        if (approved) factory.subscribe(userId, feed)
        ingest(feed, mail)
        audit.record(userId, "newsletter.receive", email)
        return InboundResult(if (approved) "ingested" else "pending")
    }

    private fun ingest(feed: FeedEntity, mail: InboundMail) {
        val item = mailToItem(mail, clock().toEpochMilli())
        saveFeedItems(feed, listOf(item), articles, maintenance, pendingApply, bodyStore, mirror)
    }

    private fun senderFor(userId: UUID, mail: InboundMail, email: String): NewsletterSenderEntity {
        val existing = senders.findByUserIdAndEmail(userId, email)
        if (existing != null) {
            existing.lastSeenAt = clock()
            if (existing.displayName == null) existing.displayName = mail.fromName
            return senders.save(existing)
        }
        val created = NewsletterSenderEntity(
            userId = userId,
            email = email,
            displayName = mail.fromName,
            status = NewsletterSenderEntity.STATUS_PENDING,
            firstSeenAt = clock(),
            lastSeenAt = clock(),
        )
        return try {
            senders.save(created)
        } catch (_: org.springframework.dao.DataIntegrityViolationException) {
            // Concurrent first delivery won the insert; adopt its row.
            val raced =
                senders.findByUserIdAndEmail(userId, email) ?: throw ApiException(HttpStatus.CONFLICT, "sender raced")
            raced.lastSeenAt = clock()
            senders.save(raced)
        }
    }

    private fun ownedSender(userId: UUID, senderId: UUID): NewsletterSenderEntity {
        val sender = senders.findById(senderId).orElse(null)
        if (sender == null || sender.userId != userId) throw ApiException(HttpStatus.NOT_FOUND, "sender not found")
        return sender
    }

    private fun senderEmailOf(mail: InboundMail): String {
        val email = mail.fromAddress.trim().lowercase()
        if (!email.contains('@') || email.contains(' ')) {
            throw ApiException(HttpStatus.BAD_REQUEST, "sender address required")
        }
        return email
    }

    private fun checkSize(mail: InboundMail) {
        val total = (mail.htmlBody?.length ?: 0) + (mail.textBody?.length ?: 0)
        if (total > MAX_BODY_CHARS) throw ApiException(HttpStatusCode.valueOf(HTTP_TOO_LARGE), "email too large")
        if (mail.subject.length > MAX_SUBJECT_CHARS) throw ApiException(HttpStatus.BAD_REQUEST, "subject too long")
    }
}
