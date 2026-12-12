package timesupapi.youtube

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

data class YoutubeInputBody(val input: String? = null)

data class YoutubeResolveJson(
    val kind: String,
    val channelId: String?,
    val playlistId: String?,
    val handle: String?,
    val title: String,
    val url: String,
    val avatarUrl: String?,
)

private const val YT_KIND = "youtube"
private const val YT_CONNECTOR = "youtube"

/** Resolve and follow YouTube channels/playlists as video sources. */
@RestController
class YoutubeController(
    private val user: IdentityUser,
    private val resolver: YoutubeResolver,
    private val feeds: FeedRepo,
    private val subs: SubscriptionRepo,
    private val sync: IngestSync,
    private val ingest: IngestService,
    private val transactions: TransactionTemplate,
    private val policies: timesupapi.policy.SourcePolicyService,
    private val audit: timesupapi.policy.AuditService,
) {
    @PostMapping("/sources/youtube/resolve", headers = ["X-Api-Version=1"])
    fun resolve(@RequestBody body: YoutubeInputBody): YoutubeResolveJson {
        val source = resolver.resolve(body.input)
        return YoutubeResolveJson(
            source.kind,
            source.channelId,
            source.playlistId,
            source.handle,
            source.title,
            source.pageUrl,
            source.avatarUrl,
        )
    }

    @PostMapping("/sources/youtube", headers = ["X-Api-Version=1"])
    fun follow(@RequestBody body: YoutubeInputBody): FeedJson {
        policies.checkFollow(user.id, YT_KIND, "www.youtube.com")
        val source = resolver.resolve(body.input)
        // DB writes only in the transaction; initial ingest fetches remotely.
        val feed = findOrSubscribe(source)
        audit.record(user.id, "follow.youtube", source.handle ?: source.channelId ?: source.playlistId ?: "youtube")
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

    private fun findOrSubscribe(source: YoutubeSource): FeedEntity {
        val feedUrl = videosFeedUrl(source)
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

    /** Global pool: one row per videos.xml URL; an existing feed wins whatever its kind. */
    private fun findOrCreate(source: YoutubeSource, feedUrl: String): FeedEntity =
        feeds.findByXmlUrl(feedUrl) ?: feeds.saveAndFlush(
            FeedEntity(
                xmlUrl = feedUrl,
                siteUrl = source.pageUrl,
                title = source.title,
                icon = source.avatarUrl,
                sourceKind = YT_KIND,
                connectorId = YT_CONNECTOR,
                connectorVersion = "1",
                pageUrl = source.pageUrl,
            ),
        )

    private fun subscribe(feedId: java.util.UUID) {
        if (!subs.existsByUserIdAndFeedId(user.id, feedId)) {
            subs.save(SubscriptionEntity(userId = user.id, feedId = feedId))
        }
    }
}

private fun videosFeedUrl(source: YoutubeSource): String = when (source.kind) {
    "channel" -> "https://www.youtube.com/feeds/videos.xml?channel_id=${source.channelId}"
    else -> "https://www.youtube.com/feeds/videos.xml?playlist_id=${source.playlistId}"
}
