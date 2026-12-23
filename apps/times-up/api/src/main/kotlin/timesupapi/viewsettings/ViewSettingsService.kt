package timesupapi.viewsettings

import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.platform.ApiException
import java.util.UUID

/**
 * Optional per-view documents. Reads return only rows that exist; the client
 * merges its defaults. Writes are atomic merge-patches in SQL, so two tabs
 * patching different fields cannot lose each other's changes.
 */
@Service
class ViewSettingsService(private val repo: ViewSettingRepo, private val mapper: ObjectMapper) {
    fun load(userId: UUID): Map<String, Map<String, Any?>> =
        repo.findByUserId(userId).associate { storageKeyOf(it.viewKind, it.viewId) to it.settings }

    @Transactional
    fun save(userId: UUID, patch: Map<String, Map<String, Any?>?>): Map<String, Map<String, Any?>> {
        for ((raw, value) in patch) applyOne(userId, parseViewKey(raw), value)
        return load(userId)
    }

    private fun applyOne(userId: UUID, key: ViewKey, patch: Map<String, Any?>?) {
        if (patch == null) {
            repo.deleteByUserIdAndViewKindAndViewId(userId, key.kind, key.id)
            return
        }
        validateViewSettings(patch)
        val upserts = patch.filterValues { it != null }
        val deletes = patch.filterValues { it == null }.keys.toList()
        if (upserts.isEmpty() && deletes.isEmpty()) return
        val patchJson = mapper.writeValueAsString(upserts)
        val deleteJson = mapper.writeValueAsString(deletes)
        if (patchJson.length > MAX_VIEW_SETTING_CHARS) {
            throw ApiException(HttpStatus.BAD_REQUEST, "view settings too large")
        }
        try {
            if (upserts.isEmpty()) {
                repo.removeFields(userId, key.kind, key.id, deleteJson)
                repo.deleteIfEmpty(userId, key.kind, key.id)
            } else {
                repo.upsertPatch(userId, key.kind, key.id, patchJson, deleteJson)
            }
        } catch (_: DataIntegrityViolationException) {
            // The jsonb size check is the backstop for repeated growth.
            throw ApiException(HttpStatus.BAD_REQUEST, "view settings too large")
        }
    }
}
