package timesupapi.highlights

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "article_highlights")
class ArticleHighlightEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    @Column(name = "article_id", nullable = false)
    var articleId: String = "",
    @Column(nullable = false, columnDefinition = "TEXT")
    var quote: String = "",
    @Column(length = 128)
    var prefix: String? = null,
    @Column(length = 128)
    var suffix: String? = null,
    @Column(nullable = false, length = 16)
    var color: String = "yellow",
    @Column(columnDefinition = "TEXT")
    var note: String? = null,
    @Column(name = "created_at")
    var createdAt: Instant = Instant.now(),
)
