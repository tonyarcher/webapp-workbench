package timesupapi.feeds

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleRepo
import timesupapi.articles.ArticleStateEntity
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
            memberships.findByFeedIdIn(feedIds)
                .filter { it.folderId in owned }
                .groupBy({ it.feedId }, { it.folderId.toString() })
        }
        val unread = articles.countUnreadByFeed(user.id, feedIds).associate { it.feedId to it.cnt.toInt() }

        val groups = feedRows
            .groupBy { normalizeFeedUrl(it.xmlUrl) }
            .filter { (key, rows) -> key.isNotBlank() && rows.size > 1 }
            .map { (key, rows) ->
                FeedDuplicateGroupJson(
                    normalizedUrl = key,
                    reason = "same-normalized-url",
                    feeds = rows.sortedBy { it.addedAt }.map { f ->
                        FeedDedupFeedJson(
                            id = f.id!!.toString(),
                            title = f.title.ifBlank { f.xmlUrl },
                            xmlUrl = f.xmlUrl,
                            siteUrl = f.siteUrl,
                            folderIds = folderMap[f.id] ?: emptyList(),
                            unreadCount = unread[f.id] ?: 0,
                        )
                    },
                )
            }
            .sortedByDescending { it.feeds.size }
        return FeedDuplicatesJson(groups)
    }

    @Transactional
    fun merge(body: FeedMergeBody): FeedMergeJson {
        val survivorId = parseUuid(body.survivorId, "survivorId")
        val dupIds = (body.duplicateIds ?: throw ApiException(HttpStatus.BAD_REQUEST, "duplicateIds array is required"))
            .map { parseUuid(it, "duplicateIds") }
            .distinct()
            .filter { it != survivorId }
        if (dupIds.isEmpty()) throw ApiException(HttpStatus.BAD_REQUEST, "duplicateIds array is required")
        val owned = subs.findFeedIdsByUserId(user.id).toSet()
        if (survivorId !in owned) throw ApiException(HttpStatus.NOT_FOUND, "Feed not found")
        val validDups = dupIds.filter { it in owned }
        if (validDups.isEmpty()) throw ApiException(HttpStatus.NOT_FOUND, "Feed not found")

        val ownedFeeds = feeds.findAllById(owned.toList()).associateBy { it.id }
        val survivorNorm = normalizeFeedUrl(ownedFeeds[survivorId]?.xmlUrl ?: "")
        val mismatched = validDups.filter { normalizeFeedUrl(ownedFeeds[it]?.xmlUrl ?: "") != survivorNorm }
        if (mismatched.isNotEmpty()) {
            throw ApiException(HttpStatus.BAD_REQUEST, "All duplicate feeds must match the survivor's normalized URL")
        }

        var movedFolders = 0
        var remappedStates = 0
        val merged = mutableListOf<String>()
        for (dupId in validDups) {
            movedFolders += moveFolders(dupId, survivorId)
            remappedStates += remapStates(dupId, survivorId)
            remapPendingStates(dupId, survivorId)
            removeDup(dupId)
            merged += dupId.toString()
        }
        return FeedMergeJson(survivorId.toString(), merged, movedFolders, remappedStates)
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
        val dupArticleIds = dupArticles.map { it.id }
        val survivorByGuid = articles.findByFeedIdIn(listOf(survivorId)).associateBy { it.guid }
        val dupById = dupArticles.associateBy { it.id }

        val remap = mutableMapOf<String, String>() // dupArticleId -> survivorArticleId
        for (dupArt in dupArticles) {
            val target = survivorByGuid[dupArt.guid] ?: continue
            remap[dupArt.id] = target.id
        }

        val stateRows = states.findByUserIdAndArticleIdIn(user.id, dupArticleIds)
        var remapped = 0
        for (st in stateRows) {
            val dupArt = dupById[st.articleId] ?: continue
            val target = survivorByGuid[dupArt.guid] ?: copyArticleToSurvivor(dupArt, survivorId)
            remap[dupArt.id] = target.id
            mergeState(user.id, target.id, st)
            remapped++
        }
        if (stateRows.isNotEmpty()) states.deleteAllInBatch(stateRows)
        remapSavedArticles(remap)
        remapBoardEntries(remap)
        return remapped
    }

    private fun remapSavedArticles(remap: Map<String, String>) {
        if (remap.isEmpty()) return
        val rows = savedArticles.findByUserIdAndArticleIdIn(user.id, remap.keys)
        for (row in rows) {
            val targetId = remap[row.articleId] ?: continue
            val existing = savedArticles.findByUserIdAndArticleId(user.id, targetId)
            if (existing != null) {
                savedArticles.delete(row)
            } else {
                row.articleId = targetId
                savedArticles.save(row)
            }
        }
    }

    private fun remapBoardEntries(remap: Map<String, String>) {
        if (remap.isEmpty()) return
        val rows = boardEntries.findByUserIdAndArticleIdIn(user.id, remap.keys)
        for (row in rows) {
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

    private fun remapPendingStates(dupId: UUID, survivorId: UUID) {
        val rows = pendingStates.findByUserIdAndFeedId(user.id, dupId)
        for (row in rows) {
            row.feedId = survivorId
            pendingStates.save(row)
        }
    }

    private fun copyArticleToSurvivor(dup: ArticleEntity, survivorId: UUID): ArticleEntity {
        val newId = articleId(survivorId, dup.guid)
        val existing = articles.findById(newId)
        if (existing.isPresent) {
            copyBody(dup.id, newId)
            return existing.get()
        }
        val copy = ArticleEntity(
            id = newId,
            feedId = survivorId,
            guid = dup.guid,
            title = dup.title,
            link = dup.link,
            normLink = dup.normLink,
            domain = dup.domain,
            author = dup.author,
            summary = dup.summary,
            excerpt = dup.excerpt,
            excerptKey = dup.excerptKey,
            excerptBytes = dup.excerptBytes,
            image = dup.image,
            sourceKind = dup.sourceKind,
            connectorId = dup.connectorId,
            connectorVersion = dup.connectorVersion,
            canonicalUrl = dup.canonicalUrl,
            sourceUrl = dup.sourceUrl,
            fetchMode = dup.fetchMode,
            comments = dup.comments,
            publishedAt = dup.publishedAt,
            fetchedAt = dup.fetchedAt,
            topicsExtractedAt = dup.topicsExtractedAt,
            evidenceExtractedAt = dup.evidenceExtractedAt,
            popularity = dup.popularity,
            engagement = dup.engagement,
            hot = dup.hot,
        )
        val saved = articles.save(copy)
        copyBody(dup.id, newId)
        return saved
    }

    private fun copyBody(fromArticleId: String, toArticleId: String) {
        if (bodies.existsById(toArticleId)) return
        val src = bodies.findById(fromArticleId).orElse(null) ?: return
        bodies.save(
            ArticleBodyEntity(
                articleId = toArticleId,
                contentHtml = src.contentHtml,
                storageKey = src.storageKey,
                byteSize = src.byteSize,
            ),
        )
    }

    private fun mergeState(uid: UUID, articleId: String, src: ArticleStateEntity) {
        val existing = states.findById(timesupapi.articles.ArticleStateId(uid, articleId)).orElse(null)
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

    private fun removeDup(dupId: UUID) {
        subs.deleteByUserIdAndFeedId(user.id, dupId)
        if (subs.countByFeedId(dupId) == 0L) {
            feeds.findById(dupId).ifPresent { feeds.delete(it) }
        }
    }

    private fun parseUuid(value: String?, field: String): UUID {
        if (value == null || !isUuid(value)) throw ApiException(HttpStatus.BAD_REQUEST, "$field is required")
        return UUID.fromString(value)
    }

    companion object {
        fun normalizeFeedUrl(raw: String): String {
            val url = safeHttpUrl(raw.trim()) ?: return raw.trim().lowercase(Locale.ROOT)
            return try {
                val uri = URI(url)
                var scheme = (uri.scheme ?: "https").lowercase(Locale.ROOT)
                val host = (uri.host ?: "").lowercase(Locale.ROOT).removePrefix("www.")
                if (scheme == "http" && uri.port == 443) scheme = "https"
                val port = if (uri.port == -1 || (scheme == "http" && uri.port == 80) ||
                    (scheme == "https" && uri.port == 443)
                ) {
                    ""
                } else {
                    ":${uri.port}"
                }
                var path = uri.rawPath?.ifBlank { "/" } ?: "/"
                if (path.length > 1) path = path.trimEnd('/')
                val query = uri.rawQuery?.let { "?$it" } ?: ""
                "$scheme://$host$port$path$query"
            } catch (_: Exception) {
                raw.trim().lowercase(Locale.ROOT)
            }
        }

        fun articleId(feedId: UUID, guid: String): String {
            val md = MessageDigest.getInstance("SHA-256")
            val bytes = md.digest("$feedId\n$guid".toByteArray(Charsets.UTF_8))
            return bytes.joinToString("") { "%02x".format(it) }
        }
    }
}
