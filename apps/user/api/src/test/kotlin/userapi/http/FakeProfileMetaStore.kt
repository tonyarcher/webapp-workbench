package userapi.http

import userapi.accounts.ProfileMetaStore
import userapi.accounts.StoredProfileMeta
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

class FakeProfileMetaStore : ProfileMetaStore {
    private val rows = ConcurrentHashMap<UUID, StoredProfileMeta>()

    override fun read(userId: UUID): StoredProfileMeta = rows[userId] ?: StoredProfileMeta()

    override fun write(userId: UUID, meta: StoredProfileMeta) {
        rows[userId] = meta
    }

    fun reset() {
        rows.clear()
    }
}
