package timesupapi.reddit

import org.springframework.http.HttpStatus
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
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.platform.toJson

data class RedditInputBody(val input: String? = null)

data class RedditResolveJson(
    val kind: String,
    val name: String,
    val title: String,
    val url: String,
    val iconUrl: String?,
)

private const val REDDIT_KIND = "reddit"
private const val REDDIT_CONNECTOR = "reddit"

/** Resolve and follow Reddit subreddits/users as sources (app-only OAuth, read-only). */
@RestController
class RedditController(
    private val user: IdentityUser,
    private val resolver: RedditResolver,
    private val feeds: FeedRepo,
    private val subs: SubscriptionRepo,
    private val sync: IngestSync,
    private val ingest: IngestService,
    private val transactions: TransactionTemplate,
    private val policies: timesupapi.policy.SourcePolicyService,
    private val audit: timesupapi.policy.AuditService,
) {
    @PostMapping("/sources/reddit/resolve", headers = ["X-Api-Version=1"])
    fun resolve(@RequestBody body: RedditInputBody): RedditResolveJson {
        val source = resolver.resolve(body.input)
        return RedditResolveJson(source.kind, source.name, source.title, source.url, source.iconUrl)
    }

    @PostMapping("/sources/reddit", headers = ["X-Api-Version=1"])
    fun follow(@RequestBody body: RedditInputBody): FeedJson {
        policies.checkFollow(user.id, REDDIT_KIND, "www.reddit.com")
        val target = parseRedditInput(body.input)
        val source = resolveForFollow(target)
        // DB writes only in the transaction; initial ingest fetches remotely.
        val feed = findOrSubscribe(source, target)
        audit.record(user.id, "follow.reddit", source.name)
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

    /** Resolution needs credentials; without them the follow still records the feed from the input. */
    private fun resolveForFollow(target: RedditTarget): RedditSource = try {
        val resolved = resolver.resolve(canonicalInput(target))
        if (resolved.kind == kindOf(target)) resolved else sourceFromTarget(target)
    } catch (err: ApiException) {
        if (err.status == HttpStatus.SERVICE_UNAVAILABLE) sourceFromTarget(target) else throw err
    }

    private fun sourceFromTarget(target: RedditTarget): RedditSource = RedditSource(
        kind = kindOf(target),
        name = target.name,
        title = when (target) {
            is RedditTarget.Subreddit -> "r/${target.name}"
            is RedditTarget.User -> "u/${target.name}"
        },
        url = profileUrl(target),
        iconUrl = null,
    )

    private fun canonicalInput(target: RedditTarget): String = when (target) {
        is RedditTarget.Subreddit -> "r/${target.name}"
        is RedditTarget.User -> "u/${target.name}"
    }

    private fun findOrSubscribe(source: RedditSource, target: RedditTarget): FeedEntity {
        val feedUrl = listingUrl(target)
        try {
            var created: FeedEntity? = null
            transactions.executeWithoutResult {
                val found = findOrCreate(source, feedUrl)
                created = found
                subscribe(found.id!!)
                sync.ensureRow(found.id!!)
            }
            return created!!
        } catch (err: org.springframework.dao.DataIntegrityViolationException) {
            var existing: FeedEntity? = null
            transactions.executeWithoutResult {
                val found = feeds.findByXmlUrl(feedUrl) ?: throw err
                existing = found
                subscribe(found.id!!)
                sync.ensureRow(found.id!!)
            }
            return existing!!
        }
    }

    /** Global pool: one row per listing URL; an existing feed wins whatever its kind. */
    private fun findOrCreate(source: RedditSource, feedUrl: String): FeedEntity =
        feeds.findByXmlUrl(feedUrl) ?: feeds.saveAndFlush(
            FeedEntity(
                xmlUrl = feedUrl,
                siteUrl = source.url,
                title = source.title,
                icon = source.iconUrl,
                sourceKind = REDDIT_KIND,
                connectorId = REDDIT_CONNECTOR,
                connectorVersion = "1",
                pageUrl = source.url,
            ),
        )

    private fun subscribe(feedId: java.util.UUID) {
        if (!subs.existsByUserIdAndFeedId(user.id, feedId)) {
            subs.save(SubscriptionEntity(userId = user.id, feedId = feedId))
        }
    }
}
