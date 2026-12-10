package timesupapi.atprotocol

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

data class AtprotocolHandleBody(val handle: String? = null)

data class AtprotocolResolveJson(
    val did: String,
    val handle: String,
    val name: String,
    val url: String,
    val avatarUrl: String?,
)

private const val AT_KIND = "atprotocol"
private const val AT_CONNECTOR = "atprotocol"

/** Resolve and follow public AT Protocol (Bluesky) actors as sources. */
@RestController
class AtprotocolController(
    private val user: IdentityUser,
    private val resolver: AtprotocolResolver,
    private val feeds: FeedRepo,
    private val subs: SubscriptionRepo,
    private val sync: IngestSync,
    private val ingest: IngestService,
    private val transactions: TransactionTemplate,
    private val policies: timesupapi.policy.SourcePolicyService,
    private val audit: timesupapi.policy.AuditService,
) {
    @PostMapping("/sources/atprotocol/resolve", headers = ["X-Api-Version=1"])
    fun resolve(@RequestBody body: AtprotocolHandleBody): AtprotocolResolveJson {
        val actor = resolver.resolve(body.handle)
        return AtprotocolResolveJson(actor.did, actor.handle, actor.displayName, actor.profileUrl, actor.avatarUrl)
    }

    @PostMapping("/sources/atprotocol", headers = ["X-Api-Version=1"])
    fun follow(@RequestBody body: AtprotocolHandleBody): FeedJson {
        val handleHost = body.handle?.substringAfter('@', body.handle)?.takeIf { it.contains('.') }
        policies.checkFollow(user.id, AT_KIND, handleHost)
        val actor = resolver.resolve(body.handle)
        // DB writes only in the transaction; initial ingest does remote fetches
        // and must not hold a connection open across network I/O.
        val feed = findOrSubscribe(actor)
        audit.record(user.id, "follow.atprotocol", actor.handle)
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

    private fun findOrSubscribe(actor: AtprotocolActor): FeedEntity {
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
                val found = feeds.findByXmlUrl(didUri(actor.did)) ?: throw err
                existing = found
                subscribe(found.id!!)
                sync.ensureRow(found.id!!)
            }
            return existing!!
        }
    }

    /** Global pool: one row per actor URL; an existing feed wins whatever its kind. */
    private fun findOrCreate(actor: AtprotocolActor): FeedEntity =
        feeds.findByXmlUrl(didUri(actor.did)) ?: feeds.saveAndFlush(
            FeedEntity(
                xmlUrl = didUri(actor.did),
                siteUrl = actor.profileUrl,
                title = actor.displayName,
                icon = actor.avatarUrl,
                sourceKind = AT_KIND,
                connectorId = AT_CONNECTOR,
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
