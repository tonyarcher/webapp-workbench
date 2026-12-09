package timesupapi.websub

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

/** One hub subscription per feed: the hub pushes updates to our callback. */
@Entity
@Table(name = "websub_subscriptions")
class WebsubEntity(
    @Id
    @Column(name = "feed_id")
    var feedId: UUID = UUID(0, 0),
    @Column(name = "hub_url")
    var hubUrl: String = "",
    @Column(name = "topic_url")
    var topicUrl: String = "",
    var secret: String = "",
    @Column(name = "lease_expires_at")
    var leaseExpiresAt: Instant? = null,
    var status: String = "discovered",
    @Column(name = "created_at")
    var createdAt: Instant = Instant.now(),
    @Column(name = "updated_at")
    var updatedAt: Instant = Instant.now(),
)
