package timesupapi.ingest
import org.springframework.stereotype.Component
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.FeedSyncEntity
import timesupapi.feeds.FeedSyncRepo
import timesupapi.fetch.RobotsBlockedException
import timesupapi.poller.PollingBackoff
import java.time.Duration
import java.time.Instant
import java.util.UUID

/** A robots-blocked feed is rechecked weekly in case the site's policy changes. */
private val ROBOTS_RECHECK: Duration = Duration.ofDays(7)

private fun shouldRename(current: String, title: String): Boolean {
    if (title.isEmpty() || title == "Untitled feed") return false
    return current == "Untitled feed" || current.isEmpty()
}

@Component
class IngestSync(private val feeds: FeedRepo, private val sync: FeedSyncRepo) {
    fun maybeRename(feed: FeedEntity, title: String) {
        if (!shouldRename(feed.title, title)) return
        feed.title = title
        feeds.save(feed)
    }

    fun maybeUpdateMeta(feed: FeedEntity, siteUrl: String?, icon: String?) {
        var changed = false
        if (siteUrl != null && feed.siteUrl != siteUrl) {
            feed.siteUrl = siteUrl
            changed = true
        }
        if (icon != null && feed.icon != icon) {
            feed.icon = icon
            changed = true
        }
        if (changed) feeds.save(feed)
    }

    fun saveError(feedId: UUID, message: String) = saveError(feedId, message, null)

    fun saveError(feedId: UUID, message: String, retryAfterSeconds: Long?) {
        val now = Instant.now()
        val row = sync.findById(feedId).orElseGet { FeedSyncEntity(feedId = feedId) }
        row.lastFetchedAt = now
        row.lastError = message
        if (message == RobotsBlockedException.MESSAGE) {
            // A policy block is not a transient failure: no growing counter, no
            // backoff. Keep the first block date and recheck weekly; a manual
            // refresh clears the wait and attempts once more.
            row.blockedByRobotsAt = row.blockedByRobotsAt ?: now
            row.nextAttemptAt = now.plus(ROBOTS_RECHECK)
        } else {
            // The feed is no longer robots-blocked: a later failure is a real
            // one, so drop the marker or the UI would keep blaming robots.txt.
            row.blockedByRobotsAt = null
            row.consecutiveFailures += 1
            row.nextAttemptAt = PollingBackoff.nextAttempt(row.consecutiveFailures, now, retryAfterSeconds)
        }
        sync.save(row)
    }

    fun saveOk(feedId: UUID, etag: String?, lastModified: String?, movedToUrl: String? = null) {
        val row = sync.findById(feedId).orElseGet { FeedSyncEntity(feedId = feedId) }
        row.lastFetchedAt = Instant.now()
        row.lastError = null
        row.consecutiveFailures = 0
        row.blockedByRobotsAt = null
        row.nextAttemptAt = null
        row.movedToUrl = movedToUrl
        if (etag != null) row.etag = etag
        if (lastModified != null) row.lastModified = lastModified
        sync.save(row)
    }

    fun saveNotModified(feedId: UUID, etag: String?, lastModified: String?, movedToUrl: String? = null) {
        val row = sync.findById(feedId).orElseGet { FeedSyncEntity(feedId = feedId) }
        row.lastFetchedAt = Instant.now()
        row.lastError = null
        row.consecutiveFailures = 0
        row.blockedByRobotsAt = null
        row.nextAttemptAt = null
        row.movedToUrl = movedToUrl
        if (etag != null) row.etag = etag
        if (lastModified != null) row.lastModified = lastModified
        sync.save(row)
    }

    fun ensureRow(feedId: UUID) {
        if (!sync.existsById(feedId)) sync.save(FeedSyncEntity(feedId = feedId))
    }

    fun ensureRows(feedIds: List<UUID>) {
        if (feedIds.isEmpty()) return
        val have = sync.findAllById(feedIds).mapNotNull { it.feedId }.toSet()
        val missing = feedIds.filter { it !in have }.map { FeedSyncEntity(feedId = it) }
        if (missing.isNotEmpty()) sync.saveAll(missing)
    }

    fun meta(feedId: UUID): Pair<String?, String?> {
        val row = sync.findById(feedId).orElse(null) ?: return null to null
        return row.etag to row.lastModified
    }

    fun clearFetched(feedId: UUID) {
        val row = sync.findById(feedId).orElse(null) ?: return
        row.lastFetchedAt = null
        sync.save(row)
    }
}
