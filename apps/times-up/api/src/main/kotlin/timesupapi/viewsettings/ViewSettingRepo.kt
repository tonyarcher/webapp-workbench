package timesupapi.viewsettings

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.util.UUID

interface ViewSettingRepo : JpaRepository<ViewSettingEntity, ViewSettingId> {
    fun findByUserId(userId: UUID): List<ViewSettingEntity>

    fun deleteByUserIdAndViewKindAndViewId(userId: UUID, viewKind: String, viewId: String)

    /** Drop the row only if the last override was just removed; a concurrent add keeps it. */
    @Modifying
    @Query(
        nativeQuery = true,
        value = """
        DELETE FROM view_settings
        WHERE user_id = :userId AND view_kind = :kind AND view_id = :id
          AND settings = '{}'::jsonb
        """,
    )
    fun deleteIfEmpty(@Param("userId") userId: UUID, @Param("kind") kind: String, @Param("id") id: String)

    /**
     * Atomic merge patch. The insert/update race collapses into one statement;
     * jsonb "||" replaces keys and the subtraction removes the null-marked ones.
     */
    @Modifying
    @Query(
        nativeQuery = true,
        value = """
        INSERT INTO view_settings (user_id, view_kind, view_id, settings, version, updated_at)
        VALUES (:userId, :kind, :id, CAST(:patch AS jsonb), 1, now())
        ON CONFLICT (user_id, view_kind, view_id) DO UPDATE
        SET settings = (view_settings.settings - ARRAY(
                SELECT jsonb_array_elements_text(CAST(:deletes AS jsonb))
            )) || CAST(:patch AS jsonb),
            version = view_settings.version + 1,
            updated_at = now()
        """,
    )
    fun upsertPatch(
        @Param("userId") userId: UUID,
        @Param("kind") kind: String,
        @Param("id") id: String,
        @Param("patch") patch: String,
        @Param("deletes") deletes: String,
    )

    /** No new fields to add: remove keys from an existing row without inserting one. */
    @Modifying
    @Query(
        nativeQuery = true,
        value = """
        UPDATE view_settings
        SET settings = settings - ARRAY(SELECT jsonb_array_elements_text(CAST(:deletes AS jsonb))),
            version = version + 1,
            updated_at = now()
        WHERE user_id = :userId AND view_kind = :kind AND view_id = :id
        """,
    )
    fun removeFields(
        @Param("userId") userId: UUID,
        @Param("kind") kind: String,
        @Param("id") id: String,
        @Param("deletes") deletes: String,
    )
}
