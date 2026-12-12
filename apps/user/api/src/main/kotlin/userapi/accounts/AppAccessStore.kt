package userapi.accounts

import java.util.UUID

/** One grant row with the owner's username resolved for display. */
data class StoredAppAccess(val id: UUID, val username: String, val app: String, val role: String)

/**
 * Per-app access grants: who may use which app, at which role. The gateway
 * checks grants through /me/access; the accounts admin screen manages them
 * through /admin/app-access. One row per (user, app); re-granting updates it.
 */
interface AppAccessStore {
    fun findByUserAndApp(userId: UUID, app: String): StoredAppAccess?

    fun listAll(): List<StoredAppAccess>

    /** Upsert one grant by username; null when no such user exists. */
    fun grant(username: String, app: String, role: String): StoredAppAccess?

    /** Delete one grant by id; false when no such grant exists. */
    fun revoke(id: UUID): Boolean
}
