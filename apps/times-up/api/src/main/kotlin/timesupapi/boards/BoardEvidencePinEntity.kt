package timesupapi.boards
import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

/** One pinned provenance slice (quote or figure) on a board. A snapshot:
 *  the tray keeps its verbatim text even if the article later changes. */
@Entity
@Table(name = "board_evidence_pins")
class BoardEvidencePinEntity(
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    var id: UUID? = null,
    @Column(name = "board_id", nullable = false)
    var boardId: UUID = UUID(0, 0),
    @Column(name = "article_id", nullable = false)
    var articleId: String = "",
    @Column(name = "article_title", nullable = false)
    var articleTitle: String = "",
    @Column(name = "feed_title")
    var feedTitle: String? = null,
    var link: String? = null,
    @Column(name = "evidence_id", nullable = false)
    var evidenceId: String = "",
    var kind: String = "",
    @Column(name = "evidence_text", nullable = false)
    var evidenceText: String = "",
    var note: String = "",
    @Column(name = "sort_order", nullable = false)
    var sortOrder: Int = 0,
    @Column(name = "added_at")
    var addedAt: Instant = Instant.now(),
)
