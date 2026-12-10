package timesupapi.activitypub

import org.springframework.transaction.support.TransactionTemplate
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedJson
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionEntity
import timesupapi.feeds.SubscriptionRepo
import timesupapi.ingest.IngestService
import timesupapi.ingest.IngestSync
import timesupapi.platform.IdentityUser
import timesupapi.platform.toJson

data class ActivityPubHandleBody(val handle: String? = null)

data class ActorResolveJson(
    val actorId: String,
    val handle: String,
    val name: String,
    val url: String,
    val outbox: String,
    val iconUrl: String?,
)

private const val AP_KIND = "activitypub"
private const val AP_CONNECTOR = "activitypub"

/** Resolve and follow public ActivityPub actors as first-class sources. */
@RestController
internal class ActivityPubController(
    private val user: IdentityUser,
    private val resolver: ActivityPubResolver,
    private val feeds: FeedRepo,
    private val subs: SubscriptionRepo,
    private val sync: IngestSync,
    private val ingest: IngestService,
    private val transactions: TransactionTemplate,
    private val policies: timesupapi.policy.SourcePolicyService,
    private val audit: timesupapi.policy.AuditService,
) {
    @PostMapping("/sources/activitypub/resolve", headers = ["X-Api-Version=1"])
    fun resolve(@RequestBody body: ActivityPubHandleBody): ActorResolveJson {
        val actor = resolver.resolve(body.handle)
        return ActorResolveJson(
            actor.actorId,
            actor.handle,
            actor.displayName,
            actor.profileUrl,
            actor.outboxUrl,
            actor.iconUrl,
        )
    }

    @PostMapping("/sources/activitypub", headers = ["X-Api-Version=1"])
    fun follow(@RequestBody body: ActivityPubHandleBody): FeedJson {
        val handleHost = body.handle?.takeIf { it.contains('@') }?.substringAfterLast('@')
        policies.checkFollow(user.id, AP_KIND, handleHost)
        val actor = resolver.resolve(body.handle)
        // DB writes only in the transaction; the initial ingest does remote
        // fetches and must not hold a connection open across network I/O.
        val feed = findOrSubscribe(actor)
        audit.record(user.id, "follow.activitypub", actor.handle)
        ingest.fetchAndIngest(feed.id!!)
        return feed.toJson(
            emptyList(),
            0,
            null,
            null,
            sourceKind = feed.sourceKind,
            itemSelector = feed.itemSelector,
            pageUrl = feed.pageUrl,
        )
    }

    private fun findOrSubscribe(actor: ActorDoc): FeedEntity {
        try {
            var created: FeedEntity? = null
            transactions.executeWithoutResult {
                val found = findOrCreate(actor)
                created = found
                subscribe(found.id!!)
                sync.ensureRow(found.id!!)
            }
            return created!!
        } catch (err: org.springframework.dao.DataIntegrityViolationException) {
            // A concurrent follow inserted the same actor URL first (unique
            // xmlUrl): converge on that row instead of surfacing a 500.
            var existing: FeedEntity? = null
            transactions.executeWithoutResult {
                val found = feeds.findByXmlUrl(actor.actorId) ?: throw err
                existing = found
                subscribe(found.id!!)
                sync.ensureRow(found.id!!)
            }
            return existing ?: throw err
        }
    }

    /** Global pool: one row per actor URL; an existing feed wins whatever its kind. */
    private fun findOrCreate(actor: ActorDoc): FeedEntity = feeds.findByXmlUrl(actor.actorId) ?: feeds.saveAndFlush(
        FeedEntity(
            xmlUrl = actor.actorId,
            siteUrl = actor.profileUrl,
            title = actor.displayName,
            icon = actor.iconUrl,
            sourceKind = AP_KIND,
            connectorId = AP_CONNECTOR,
            connectorVersion = "1",
            pageUrl = actor.profileUrl,
        ),
    )

    private fun subscribe(feedId: java.util.UUID) {
        if (!subs.existsByUserIdAndFeedId(user.id, feedId)) {
            subs.save(SubscriptionEntity(userId = user.id, feedId = feedId))
        }
    }
}
