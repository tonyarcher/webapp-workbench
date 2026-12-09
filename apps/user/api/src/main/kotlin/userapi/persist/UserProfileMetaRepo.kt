package userapi.persist

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import java.time.Instant
import java.util.UUID

interface UserProfileMetaRepo : JpaRepository<UserProfileMetaEntity, UUID> {
    /**
     * One-statement upsert: two concurrent first writes for the same user
     * both land (the second updates), instead of one failing on the PK.
     */
    @Modifying
    @Query(
        value = """
            insert into user_profile_meta (user_id, apps_filter, apps_pinned, updated_at)
            values (?1, ?2, ?3, ?4)
            on conflict (user_id) do update set
                apps_filter = excluded.apps_filter,
                apps_pinned = excluded.apps_pinned,
                updated_at = excluded.updated_at
        """,
        nativeQuery = true,
    )
    fun upsert(userId: UUID, appsFilter: String, appsPinned: String, updatedAt: Instant)
}
