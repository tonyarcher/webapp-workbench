package userapi.accounts

import org.springframework.transaction.annotation.Transactional
import userapi.persist.UserProfileMetaRepo
import java.time.Instant
import java.util.UUID

open class JpaProfileMetaStore(private val repo: UserProfileMetaRepo) : ProfileMetaStore {
    override fun read(userId: UUID): StoredProfileMeta {
        val row = repo.findById(userId).orElse(null) ?: return StoredProfileMeta()
        return StoredProfileMeta(
            appsFilter = row.appsFilter,
            appsPinned = row.appsPinned.split(",").filter { it.isNotBlank() },
        )
    }

    @Transactional
    override fun write(userId: UUID, meta: StoredProfileMeta) {
        repo.upsert(userId, meta.appsFilter, meta.appsPinned.joinToString(","), Instant.now())
    }
}
