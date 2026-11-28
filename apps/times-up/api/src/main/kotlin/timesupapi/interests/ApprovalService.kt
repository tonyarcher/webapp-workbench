package timesupapi.interests

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.support.TransactionSynchronization
import org.springframework.transaction.support.TransactionSynchronizationManager
import timesupapi.feeds.OpmlImportService
import timesupapi.platform.ApiException
import timesupapi.platform.domainOf
import timesupapi.platform.safeHttpUrl
import timesupapi.poller.FeedPoller
import java.util.UUID

private const val CONFIRM_TOKEN = "approve"
private const val MAX_TITLE = 200
private const val MAX_FOLDER = 100
private const val LINKED_CONFIDENCE = 0.8

data class SourceApprovalResult(
    val feedId: String,
    val addedFeeds: Int,
    val addedFolders: Int,
    val subscribedFeeds: Int,
)

/** R23 explicit approval through the existing OPML subscription path. */
@Service
class ApprovalService(
    private val sources: SourceService,
    private val opmlImport: OpmlImportService,
    private val poller: FeedPoller,
) {
    @Transactional
    fun approve(
        userId: UUID,
        sourceId: UUID,
        feedUrl: String,
        title: String,
        folder: String,
        confirm: String,
    ): SourceApprovalResult {
        requireConfirm(confirm)
        val source = requireSource(userId, sourceId)
        val url = requireMatchingFeed(source, feedUrl)
        val expectedHost = requireNotNull(source.host)
        val cleanTitle = title.trim().ifEmpty { source.label }.take(MAX_TITLE)
        val cleanFolder = folder.trim().take(MAX_FOLDER)
        val imported = opmlImport.run(userId, buildOpml(url, cleanTitle, cleanFolder))
        val feed = imported.feeds.firstOrNull { it.url == url }
            ?: throw ApiException(HttpStatus.INTERNAL_SERVER_ERROR, "approved feed was not imported")
        val feedId = UUID.fromString(feed.id)
        sources.linkFeed(userId, sourceId, feedId, expectedHost, maxOf(source.confidence, LINKED_CONFIDENCE))
        queueAfterCommit(feedId)
        return SourceApprovalResult(feed.id, imported.addedFeeds, imported.addedFolders, imported.subscribedFeeds)
    }

    private fun queueAfterCommit(feedId: UUID) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            poller.queue(listOf(feedId))
            return
        }
        TransactionSynchronizationManager.registerSynchronization(
            object : TransactionSynchronization {
                override fun afterCommit() {
                    poller.queue(listOf(feedId))
                }
            },
        )
    }

    private fun requireConfirm(confirm: String) {
        if (confirm != CONFIRM_TOKEN) throw ApiException(HttpStatus.BAD_REQUEST, "confirm must equal $CONFIRM_TOKEN")
    }

    private fun requireSource(userId: UUID, sourceId: UUID): SourceEntity =
        sources.get(userId, sourceId) ?: throw ApiException(HttpStatus.NOT_FOUND, "no such source")

    private fun requireMatchingFeed(source: SourceEntity, feedUrl: String): String {
        val url = safeHttpUrl(feedUrl) ?: throw ApiException(HttpStatus.BAD_REQUEST, "invalid feed URL")
        if (domainOf(url) != requireResolvedHost(source)) {
            throw ApiException(HttpStatus.BAD_REQUEST, "feed URL does not match source host")
        }
        return url
    }

    private fun requireResolvedHost(source: SourceEntity): String =
        source.host ?: throw ApiException(HttpStatus.CONFLICT, "source is not resolved")

    private fun buildOpml(url: String, title: String, folder: String): String {
        val item = itemXml(url, title)
        val body = if (folder.isEmpty()) {
            item
        } else {
            "<outline text=\"" + escape(folder) + "\" title=\"" + escape(folder) + "\">" + item + "</outline>"
        }
        return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
            "<opml version=\"2.0\"><head><title>Times Up source approval</title></head><body>" + body + "</body></opml>"
    }

    private fun itemXml(url: String, title: String): String =
        "<outline type=\"rss\" text=\"" + escape(title) + "\" title=\"" + escape(title) +
            "\" xmlUrl=\"" + escape(url) + "\"/>"

    private fun escape(value: String): String = value
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;")
}
