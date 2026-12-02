package timesupapi.feeds

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleRepo
import timesupapi.articles.ArticleStateEntity
import timesupapi.articles.ArticleStateId
import timesupapi.articles.ArticleStateRepo
import timesupapi.boards.BoardEntryRepo
import timesupapi.boards.SavedArticleRepo
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.platform.isUuid
import timesupapi.platform.safeHttpUrl
import timesupapi.storage.ArticleBodyEntity
import timesupapi.storage.ArticleBodyRepo
import java.net.URI
import java.security.MessageDigest
import java.util.Locale
import java.util.UUID

@Service
class FeedDedupService(
    private val user: IdentityUser,
    private val feeds: FeedRepo,
    private val subs: SubscriptionRepo,
    private val folders: FolderRepo,
    private val memberships: FolderFeedRepo,
    private val articles: ArticleRepo,
    private val states: ArticleStateRepo,
    private val bodies: ArticleBodyRepo,
    private val savedArticles: SavedArticleRepo,
    private val boardEntries: BoardEntryRepo,
    private val pendingStates: PendingStateRepo,
) {
    fun detect(): FeedDuplicatesJson {
        val feedIds = subs.findFeedIdsByUserId(user.id)
        if (feedIds.size < 2) return FeedDuplicatesJson(emptyList())
        val feedRows = feeds.findAllById(feedIds)
        val owned = folders.findByUserIdOrderBySortOrderAscCreatedAtAsc(user.id).mapNotNull { it.id }.toSet()
        val folderMap = if (owned.isEmpty()) {
            emptyMap()
        } else {
            memberships.findByFeedIdIn(feedIds).filter {
                it.folderId in owned
            }.groupBy({ it.feedId }, { it.folderId.toString() })
        }
        val unread = articles.countUnreadByFeed(user.id, feedIds).associate { it.feedId to it.cnt.toInt() }
        return FeedDuplicatesJson(duplicateGroups(feedRows, folderMap, unread))
    }

    @Transactional
    fun merge(body: FeedMergeBody): FeedMergeJson {
        val (survivorId, validDups) = resolveMerge(body)
        var movedFolders = 0
        var remappedStates = 0
        val merged = mutableListOf<String>()
        for (dupId in validDups) {
            movedFolders += moveFolders(dupId, survivorId)
            remappedStates += remapStates(dupId, survivorId)
            for (row in pendingStates.findByUserIdAndFeedId(user.id, dupId)) {
                row.feedId = survivorId
                pendingStates.save(row)
            }
            subs.deleteByUserIdAndFeedId(user.id, dupId)
            if (subs.countByFeedId(dupId) == 0L) feeds.findById(dupId).ifPresent { feeds.delete(it) }
            merged += dupId.toString()
        }
        return FeedMergeJson(survivorId.toString(), merged, movedFolders, remappedStates)
    }

    private fun resolveMerge(body: FeedMergeBody): Pair<UUID, List<UUID>> {
        val survivorId = requireUuid(body.survivorId, "survivorId")
        val rawDups = body.duplicateIds ?: apiError(HttpStatus.BAD_REQUEST, "duplicateIds array is required")
        val dupIds = rawDups.map { requireUuid(it, "duplicateIds") }.distinct().filter { it != survivorId }
        if (dupIds.isEmpty()) apiError(HttpStatus.BAD_REQUEST, "duplicateIds array is required")
        val owned = subs.findFeedIdsByUserId(user.id).toSet()
        if (survivorId !in owned) apiError(HttpStatus.NOT_FOUND, "Feed not found")
        val validDups = dupIds.filter { it in owned }
        if (validDups.isEmpty()) apiError(HttpStatus.NOT_FOUND, "Feed not found")
        val ownedFeeds = feeds.findAllById(owned.toList()).associateBy { it.id }
        val survivorNorm = normalizeFeedUrl(ownedFeeds[survivorId]?.xmlUrl ?: "")
        if (validDups.any { normalizeFeedUrl(ownedFeeds[it]?.xmlUrl ?: "") != survivorNorm }) {
            apiError(HttpStatus.BAD_REQUEST, "All duplicate feeds must match the survivor's normalized URL")
        }
        return survivorId to validDups
    }

    private fun moveFolders(dupId: UUID, survivorId: UUID): Int {
        val ownedFolderIds = folders.findByUserIdOrderBySortOrderAscCreatedAtAsc(user.id).mapNotNull { it.id }
        if (ownedFolderIds.isEmpty()) return 0
        val dupMemberships = memberships.findByFeedId(dupId).filter { it.folderId in ownedFolderIds }
        var moved = 0
        for (m in dupMemberships) {
            if (!memberships.existsByFolderIdAndFeedId(m.folderId, survivorId)) {
                memberships.save(FolderFeedEntity(folderId = m.folderId, feedId = survivorId))
                moved++
            }
        }
        memberships.deleteByFeedIdAndFolderIdIn(dupId, ownedFolderIds)
        return moved
    }

    private fun remapStates(dupId: UUID, survivorId: UUID): Int {
        val dupArticles = articles.findByFeedIdIn(listOf(dupId))
        if (dupArticles.isEmpty()) return 0
        val survivorByGuid = articles.findByFeedIdIn(listOf(survivorId)).associateBy { it.guid }
        val dupById = dupArticles.associateBy { it.id }
        val remap = dupArticles.mapNotNull { dup ->
            survivorByGuid[dup.guid]?.let { dup.id to it.id }
        }.toMap(mutableMapOf())
        val stateRows = states.findByUserIdAndArticleIdIn(user.id, dupArticles.map { it.id })
        for (st in stateRows) {
            val dupArt = dupById[st.articleId] ?: continue
            val target = survivorByGuid[dupArt.guid] ?: copyArticleToSurvivor(dupArt, survivorId)
            remap[dupArt.id] = target.id
            upsertMergedState(user.id, target.id, st)
        }
        if (stateRows.isNotEmpty()) states.deleteAllInBatch(stateRows)
        remapArticleRefs(remap)
        return stateRows.size
    }

    private fun remapArticleRefs(remap: Map<String, String>) {
        if (remap.isEmpty()) return
        for (row in savedArticles.findByUserIdAndArticleIdIn(user.id, remap.keys)) {
            val targetId = remap[row.articleId] ?: continue
            val existing = savedArticles.findByUserIdAndArticleId(user.id, targetId)
            if (existing != null) {
                savedArticles.delete(row)
            } else {
                row.articleId = targetId
                savedArticles.save(row)
            }
        }
        for (row in boardEntries.findByUserIdAndArticleIdIn(user.id, remap.keys)) {
            val targetId = remap[row.articleId] ?: continue
            val existing = boardEntries.findByBoardIdAndArticleId(row.boardId, targetId)
            if (existing != null) {
                boardEntries.delete(row)
            } else {
                row.articleId = targetId
                boardEntries.save(row)
            }
        }
    }

    private fun copyArticleToSurvivor(dup: ArticleEntity, survivorId: UUID): ArticleEntity {
        val newId = articleId(survivorId, dup.guid)
        return articles.findById(newId).orElse(null)?.also { copyBody(dup.id, newId) }
            ?: articles.save(survivorCopy(dup, survivorId, newId)).also { copyBody(dup.id, newId) }
    }

    private fun copyBody(fromId: String, toId: String) {
        if (bodies.existsById(toId)) return
        bodies.findById(fromId).orElse(null)?.let {
            bodies.save(
                ArticleBodyEntity(
                    articleId = toId,
                    contentHtml = it.contentHtml,
                    storageKey = it.storageKey,
                    byteSize = it.byteSize,
                ),
            )
        }
    }

    private fun survivorCopy(dup: ArticleEntity, survivorId: UUID, newId: String): ArticleEntity = ArticleEntity(
        id = newId, feedId = survivorId, guid = dup.guid, title = dup.title, link = dup.link,
        normLink = dup.normLink, domain = dup.domain, author = dup.author, summary = dup.summary,
        excerpt = dup.excerpt, excerptKey = dup.excerptKey, excerptBytes = dup.excerptBytes, image = dup.image,
        sourceKind = dup.sourceKind, connectorId = dup.connectorId, connectorVersion = dup.connectorVersion,
        canonicalUrl = dup.canonicalUrl, sourceUrl = dup.sourceUrl, fetchMode = dup.fetchMode,
        comments = dup.comments, publishedAt = dup.publishedAt, fetchedAt = dup.fetchedAt,
        topicsExtractedAt = dup.topicsExtractedAt, evidenceExtractedAt = dup.evidenceExtractedAt,
        popularity = dup.popularity, engagement = dup.engagement, hot = dup.hot,
    )

    private fun upsertMergedState(uid: UUID, articleId: String, src: ArticleStateEntity) {
        val existing = states.findById(ArticleStateId(uid, articleId)).orElse(null)
        if (existing == null) {
            states.save(
                ArticleStateEntity(
                    userId = uid,
                    articleId = articleId,
                    read = src.read,
                    readAt = src.readAt,
                    starred = src.starred,
                ),
            )
            return
        }
        existing.read = existing.read || src.read
        existing.starred = existing.starred || src.starred
        existing.readAt = listOfNotNull(existing.readAt, src.readAt).minOrNull()
        states.save(existing)
    }

    companion object {
        private const val HTTP_PORT = 80
        private const val HTTPS_PORT = 443

        private fun apiError(status: HttpStatus, msg: String): Nothing = throw ApiException(status, msg)

        private fun requireUuid(value: String?, field: String): UUID {
            if (value == null || !isUuid(value)) apiError(HttpStatus.BAD_REQUEST, "$field is required")
            return UUID.fromString(value)
        }

        private fun duplicateGroups(
            feedRows: List<FeedEntity>,
            folderMap: Map<UUID, List<String>>,
            unread: Map<UUID, Int>,
        ): List<FeedDuplicateGroupJson> = feedRows.groupBy { normalizeFeedUrl(it.xmlUrl) }
            .filter { (key, rows) -> key.isNotBlank() && rows.size > 1 }
            .map { (key, rows) ->
                FeedDuplicateGroupJson(
                    key,
                    "same-normalized-url",
                    rows.sortedBy { it.addedAt }.map { f ->
                        FeedDedupFeedJson(
                            f.id!!.toString(),
                            f.title.ifBlank { f.xmlUrl },
                            f.xmlUrl,
                            f.siteUrl,
                            folderMap[f.id] ?: emptyList(),
                            unread[f.id] ?: 0,
                        )
                    },
                )
            }.sortedByDescending { it.feeds.size }

        fun normalizeFeedUrl(raw: String): String {
            val url = safeHttpUrl(raw.trim()) ?: return raw.trim().lowercase(Locale.ROOT)
            return try {
                val uri = URI(url)
                val scheme = normalizedScheme(uri)
                val host = (uri.host ?: "").lowercase(Locale.ROOT).removePrefix("www.")
                val port = portSuffix(scheme, uri.port)
                val path = normalizedPath(uri.rawPath)
                val query = uri.rawQuery?.let { "?$it" } ?: ""
                "$scheme://$host$port$path$query"
            } catch (_: Exception) {
                raw.trim().lowercase(Locale.ROOT)
            }
        }

        private fun normalizedScheme(uri: URI): String {
            val scheme = (uri.scheme ?: "https").lowercase(Locale.ROOT)
            return if (scheme == "http" && uri.port == HTTPS_PORT) "https" else scheme
        }

        private fun portSuffix(scheme: String, port: Int): String =
            if (port == -1 || isDefaultPort(scheme, port)) "" else ":$port"

        private fun isDefaultPort(scheme: String, port: Int): Boolean =
            (scheme == "http" && port == HTTP_PORT) || (scheme == "https" && port == HTTPS_PORT)

        private fun normalizedPath(rawPath: String?): String {
            val path = rawPath?.ifBlank { "/" } ?: "/"
            return if (path.length > 1) path.trimEnd('/') else path
        }

        fun articleId(feedId: UUID, guid: String): String {
            val md = MessageDigest.getInstance("SHA-256")
            val bytes = md.digest("$feedId\n$guid".toByteArray(Charsets.UTF_8))
            return bytes.joinToString("") { "%02x".format(it) }
        }
    }
}
