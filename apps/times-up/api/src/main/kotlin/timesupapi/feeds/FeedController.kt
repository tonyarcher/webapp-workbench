package timesupapi.feeds
import jakarta.servlet.http.HttpServletRequest
import org.springframework.http.HttpStatus
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import timesupapi.articles.ArticleRepo
import timesupapi.ingest.IngestSync
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.platform.currentRequestIds
import timesupapi.platform.isUuid
import timesupapi.platform.safeHttpUrl
import timesupapi.platform.toJson
import timesupapi.poller.FeedPoller
import java.net.URI
import java.util.UUID

@RestController
class FeedController(
    private val user: IdentityUser,
    private val feeds: FeedRepo,
    private val folders: FolderRepo,
    private val sync: IngestSync,
    private val poller: FeedPoller,
    private val articleRepo: ArticleRepo,
    private val syncRows: FeedSyncRepo,
    private val subs: SubscriptionRepo,
    private val membershipService: MembershipService,
    private val policies: timesupapi.policy.SourcePolicyService,
    private val audit: timesupapi.policy.AuditService,
) {
    @PostMapping("/feeds", headers = ["X-Api-Version=1"])
    fun create(@RequestBody body: CreateFeedBody, request: HttpServletRequest): FeedJson {
        val url = body.url ?: throw ApiException(HttpStatus.BAD_REQUEST, "url is required")
        val validated =
            safeHttpUrl(url) ?: throw ApiException(HttpStatus.BAD_REQUEST, "Invalid feed URL (must be http/https)")
        policies.checkFollow(user.id, "rss", URI(validated).host)
        val folderIds = parseFolderIds(body.folderIds ?: emptyList())
        requireOwnedFolders(folderIds)
        val title = URI(validated).toURL().host
        val feed = upsertFeed(validated, title)
        ensureSubscribed(feed.id!!)
        folderIds.forEach { membershipService.addMembership(it, feed.id!!) }
        sync.ensureRow(feed.id!!)
        audit.record(user.id, "follow.rss", URI(validated).host ?: validated)
        poller.queue(listOf(feed.id!!), currentRequestIds(request))
        return loadedFeed(feed.id!!)
    }

    @PutMapping("/feeds/{id}/folders", headers = ["X-Api-Version=1"])
    @Transactional
    fun setFolders(@PathVariable id: String, @RequestBody body: FolderIdsBody): OkBody {
        if (!isUuid(id)) throw ApiException(HttpStatus.BAD_REQUEST, "invalid feed id")
        val folderIds = body.folderIds ?: throw ApiException(HttpStatus.BAD_REQUEST, "folderIds array is required")
        val feedId = UUID.fromString(id)
        requireSubscribed(feedId)
        val uuids = parseFolderIds(folderIds)
        requireOwnedFolders(uuids)
        membershipService.removeOwnMemberships(user.id, feedId)
        uuids.forEach { membershipService.addMembership(it, feedId) }
        return OkBody()
    }

    private fun loadedFeed(feedId: UUID): FeedJson {
        requireSubscribed(feedId)
        val fresh = feeds.findById(feedId).orElseThrow { ApiException(HttpStatus.NOT_FOUND, "Feed not found") }
        val st = syncRows.findById(feedId).orElse(null)
        return fresh.toJson(
            membershipService.ownedFolderIds(user.id, feedId),
            articleRepo.countUnread(feedId, user.id).toInt(),
            st?.lastFetchedAt?.toEpochMilli(),
            st?.lastError,
            st?.consecutiveFailures ?: 0,
            "ok",
            fresh.sourceKind,
            fresh.itemSelector,
            fresh.pageUrl,
            st?.movedToUrl,
        )
    }

    private fun requireSubscribed(feedId: UUID) {
        if (!subs.existsByUserIdAndFeedId(user.id, feedId)) throw ApiException(HttpStatus.NOT_FOUND, "Feed not found")
    }

    private fun ensureSubscribed(feedId: UUID) {
        if (!subs.existsByUserIdAndFeedId(user.id, feedId)) {
            subs.save(SubscriptionEntity(userId = user.id, feedId = feedId))
        }
    }

    private fun upsertFeed(url: String, title: String): FeedEntity {
        val existing = feeds.findByXmlUrl(url)
        if (existing != null) return existing
        return feeds.save(FeedEntity(xmlUrl = url, title = title, connectorId = "rss", connectorVersion = "1"))
    }

    private fun requireOwnedFolders(ids: List<UUID>) {
        if (ids.isEmpty()) return
        val owned = folders.findByUserIdAndIdIn(user.id, ids)
        if (owned.size != ids.size) throw ApiException(HttpStatus.BAD_REQUEST, "Unknown folder in folderIds")
    }

    private fun parseFolderIds(raw: List<String>): List<UUID> {
        if (raw.any { !isUuid(it) }) throw ApiException(HttpStatus.BAD_REQUEST, "Unknown folder in folderIds")
        return raw.map { UUID.fromString(it) }
    }
}
