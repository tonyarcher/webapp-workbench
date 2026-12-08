package timesupapi.readingpage

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "published_pages")
class PublishedPageEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    var slug: String = "",
    var title: String = "",
    var html: String = "",
    @Column(name = "board_id")
    var boardId: String? = null,
    /** SHA-256 of the share token; the raw token only exists in the owner's link. */
    @Column(name = "token_hash", nullable = false)
    var tokenHash: String = "",
    @Column(name = "created_at")
    var createdAt: Instant = Instant.now(),
)
