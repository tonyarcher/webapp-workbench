package timesupapi.boards
import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

interface BoardEvidencePinRepo : JpaRepository<BoardEvidencePinEntity, UUID> {
    fun findByBoardIdOrderBySortOrderAscAddedAtAsc(boardId: UUID): List<BoardEvidencePinEntity>
    fun findByBoardIdAndEvidenceId(boardId: UUID, evidenceId: String): BoardEvidencePinEntity?
    fun findByBoardIdAndId(boardId: UUID, id: UUID): BoardEvidencePinEntity?
    fun findByBoardIdAndIdIn(boardId: UUID, ids: Collection<UUID>): List<BoardEvidencePinEntity>
    fun findFirstByBoardIdOrderBySortOrderDesc(boardId: UUID): BoardEvidencePinEntity?
    fun deleteByBoardIdAndId(boardId: UUID, id: UUID)
}
