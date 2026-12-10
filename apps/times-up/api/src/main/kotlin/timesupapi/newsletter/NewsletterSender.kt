package timesupapi.newsletter

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.jpa.repository.JpaRepository
import java.time.Instant
import java.util.UUID

/** One sender/publication per user. Status gates visibility: pending senders
 *  ingest into an unsubscribed synthetic feed, approved senders are
 *  subscribed, blocked senders are dropped and unsubscribed. */
@Entity
@Table(name = "newsletter_senders")
class NewsletterSenderEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    var email: String = "",
    @Column(name = "display_name")
    var displayName: String? = null,
    var status: String = STATUS_PENDING,
    @Column(name = "first_seen_at")
    var firstSeenAt: Instant = Instant.now(),
    @Column(name = "last_seen_at")
    var lastSeenAt: Instant = Instant.now(),
) {
    companion object {
        const val STATUS_PENDING = "pending"
        const val STATUS_APPROVED = "approved"
        const val STATUS_BLOCKED = "blocked"
    }
}

interface NewsletterSenderRepo : JpaRepository<NewsletterSenderEntity, UUID> {
    fun findByUserIdAndEmail(userId: UUID, email: String): NewsletterSenderEntity?
    fun findByUserIdOrderByLastSeenAtDesc(userId: UUID): List<NewsletterSenderEntity>
}
