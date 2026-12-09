package userapi.accounts

import java.util.UUID

data class StoredProfileMeta(val appsFilter: String = "", val appsPinned: List<String> = emptyList())

/**
 * Per-user gateway umbrella preferences. One row per user, created lazily
 * on first write; a missing row reads as empty.
 */
interface ProfileMetaStore {
    fun read(userId: UUID): StoredProfileMeta

    fun write(userId: UUID, meta: StoredProfileMeta)
}
