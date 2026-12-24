package timesupapi.boards

import java.util.UUID

private const val ALL_SCOPE_KIND = "all"

/**
 * Reset saved searches scoped to an entity that is being deleted. The scope
 * target is a polymorphic UUID without a foreign key, so callers must run
 * this in the same transaction as the folder or feed delete.
 */
fun SavedSearchRepo.clearDeletedScope(userId: UUID, scopeKind: String, scopeId: UUID) {
    resetScope(findByUserIdAndScopeKindAndScopeId(userId, scopeKind, scopeId))
}

/** Reset every user's saved searches scoped to a feed removed from the global pool. */
fun SavedSearchRepo.clearDeletedScope(scopeKind: String, scopeId: UUID) {
    resetScope(findByScopeKindAndScopeId(scopeKind, scopeId))
}

private fun SavedSearchRepo.resetScope(rows: List<SavedSearchEntity>) {
    if (rows.isEmpty()) return
    for (row in rows) {
        row.scopeKind = ALL_SCOPE_KIND
        row.scopeId = null
    }
    saveAll(rows)
}
