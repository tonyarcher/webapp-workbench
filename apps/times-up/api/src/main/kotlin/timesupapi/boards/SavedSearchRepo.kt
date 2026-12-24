package timesupapi.boards
import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

interface SavedSearchRepo : JpaRepository<SavedSearchEntity, UUID> {
    fun findByUserIdOrderBySortOrderAscCreatedAtAsc(userId: UUID): List<SavedSearchEntity>
    fun findByUserIdAndId(userId: UUID, id: UUID): SavedSearchEntity?
    fun findByUserIdAndIdIn(userId: UUID, ids: Collection<UUID>): List<SavedSearchEntity>
    fun findByUserIdAndScopeKindAndScopeId(userId: UUID, scopeKind: String, scopeId: UUID): List<SavedSearchEntity>
    fun findByScopeKindAndScopeId(scopeKind: String, scopeId: UUID): List<SavedSearchEntity>
}
