package timesupapi.notes
import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import jakarta.persistence.UniqueConstraint
import java.time.Instant
import java.util.UUID

@Entity
@Table(
    name = "user_notes",
    uniqueConstraints = [UniqueConstraint(columnNames = ["user_id", "article_id"])],
)
class UserNoteEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "user_id", nullable = false)
    var userId: UUID = UUID(0, 0),
    @Column(name = "article_id", nullable = false)
    var articleId: String = "",
    var body: String = "",
    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant = Instant.now(),
)
