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

/** Per-user inbound address credential. Only the token hash is stored; the
 *  raw token is shown once at creation/regeneration (reading-page pattern). */
@Entity
@Table(name = "newsletter_addresses")
class NewsletterAddressEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false, unique = true)
    var userId: UUID = UUID(0, 0),
    @Column(name = "token_hash", nullable = false, unique = true)
    var tokenHash: String = "",
    var enabled: Boolean = true,
    @Column(name = "created_at")
    var createdAt: Instant = Instant.now(),
    @Column(name = "updated_at")
    var updatedAt: Instant = Instant.now(),
)

interface NewsletterAddressRepo : JpaRepository<NewsletterAddressEntity, UUID> {
    fun findByUserId(userId: UUID): NewsletterAddressEntity?
    fun findByTokenHash(tokenHash: String): NewsletterAddressEntity?
}
