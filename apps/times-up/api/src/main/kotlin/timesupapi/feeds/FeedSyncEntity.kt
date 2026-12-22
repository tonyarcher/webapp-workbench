package timesupapi.feeds
import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "feed_sync")
class FeedSyncEntity(
    @Id
    @Column(name = "feed_id")
    var feedId: UUID = UUID(0, 0),
    var etag: String? = null,
    @Column(name = "last_modified")
    var lastModified: String? = null,
    @Column(name = "last_fetched_at")
    var lastFetchedAt: Instant? = null,
    @Column(name = "last_error")
    var lastError: String? = null,
    @Column(name = "consecutive_failures")
    var consecutiveFailures: Int = 0,
    @Column(name = "next_attempt_at")
    var nextAttemptAt: Instant? = null,
    @Column(name = "moved_to_url")
    var movedToUrl: String? = null,
    @Column(nullable = false)
    var paused: Boolean = false,
    @Column(name = "blocked_by_robots_at")
    var blockedByRobotsAt: Instant? = null,
)
