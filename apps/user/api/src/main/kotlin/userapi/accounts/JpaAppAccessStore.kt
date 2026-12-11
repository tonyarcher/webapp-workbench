package userapi.accounts

import org.springframework.dao.DataIntegrityViolationException
import userapi.persist.AppAccessEntity
import userapi.persist.AppAccessRepo
import userapi.persist.UserRepo
import java.util.UUID

class JpaAppAccessStore(private val repo: AppAccessRepo, private val userRepo: UserRepo) : AppAccessStore {
    override fun findByUserAndApp(userId: UUID, app: String): StoredAppAccess? {
        val entity = repo.findByUserIdAndApp(userId, app) ?: return null
        return stored(entity)
    }

    override fun listAll(): List<StoredAppAccess> {
        val rows = repo.findAll().map { stored(it) }
        return rows.sortedWith(compareBy({ it.app }, { it.username }))
    }

    override fun grant(username: String, app: String, role: String): StoredAppAccess? {
        val user = userRepo.findByUsername(username) ?: return null
        val userId = user.id ?: return null
        val entity = repo.findByUserIdAndApp(userId, app)
            ?: AppAccessEntity(userId = userId, app = app, role = role)
        entity.role = role
        return stored(saveGrant(entity, userId, app, role))
    }

    /**
     * Save one upsert. Two concurrent grants for the same (user, app) can both
     * miss the read and race the insert; the loser re-reads the winner's row
     * and updates its role instead of surfacing the unique violation as a 500.
     */
    private fun saveGrant(entity: AppAccessEntity, userId: UUID, app: String, role: String): AppAccessEntity {
        try {
            return repo.save(entity)
        } catch (violation: DataIntegrityViolationException) {
            val winner = repo.findByUserIdAndApp(userId, app) ?: throw violation
            winner.role = role
            return repo.save(winner)
        }
    }

    override fun revoke(id: UUID): Boolean {
        if (!repo.existsById(id)) return false
        repo.deleteById(id)
        return true
    }

    private fun stored(entity: AppAccessEntity): StoredAppAccess {
        val username = userRepo.findById(entity.userId).map { it.username }.orElse("")
        return StoredAppAccess(requireNotNull(entity.id), username, entity.app, entity.role)
    }
}
