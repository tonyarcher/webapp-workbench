package userapi.http

import userapi.accounts.AccountStore
import userapi.accounts.AppAccessStore
import userapi.accounts.StoredAppAccess
import userapi.accounts.StoredSession
import userapi.accounts.StoredUser
import userapi.domain.LockoutState
import userapi.domain.PasswordHasher
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

class PlainHasher : PasswordHasher {
    override fun hash(password: String): String = "plain:$password"
    override fun verify(password: String, passwordHash: String): Boolean = passwordHash == "plain:$password"
}

class FakeAccountStore : AccountStore {
    private val users = ConcurrentHashMap<UUID, StoredUser>()
    private val byName = ConcurrentHashMap<String, UUID>()
    private val sessions = ConcurrentHashMap<String, Pair<UUID, Instant>>()

    override fun createUser(username: String, passwordHash: String): UUID? {
        if (byName.containsKey(username)) return null
        val id = UUID.randomUUID()
        users[id] = StoredUser(id, username, passwordHash, 0, null)
        byName[username] = id
        return id
    }

    override fun findByUsername(username: String): StoredUser? {
        val id = byName[username] ?: return null
        return users[id]
    }

    override fun findById(id: UUID): StoredUser? = users[id]

    override fun writeLockout(id: UUID, state: LockoutState) {
        val user = users[id] ?: return
        users[id] = user.copy(failedLogins = state.failedLogins, lockedUntil = state.lockedUntil)
    }

    override fun insertSession(userId: UUID, tokenHash: String, expiresAt: Instant) {
        sessions[tokenHash] = userId to expiresAt
    }

    override fun findSession(tokenHash: String, now: Instant): StoredSession? {
        val pair = sessions[tokenHash] ?: return null
        if (!pair.second.isAfter(now)) return null
        val user = users[pair.first] ?: return null
        return StoredSession(user.id, user.username, pair.second, user.totpEnabled)
    }

    override fun deleteSession(tokenHash: String) {
        sessions.remove(tokenHash)
    }

    fun setTotpEnabled(id: UUID, enabled: Boolean) {
        val user = users[id] ?: return
        users[id] = user.copy(totpEnabled = enabled)
    }

    /** Drop every row so a cached Spring context does not leak state into the next test. */
    fun reset() {
        users.clear()
        byName.clear()
        sessions.clear()
    }
}

class FakeAppAccessStore(private val userIdOf: (String) -> UUID?) : AppAccessStore {
    private val rows = ConcurrentHashMap<Pair<UUID, String>, StoredAppAccess>()

    override fun findByUserAndApp(userId: UUID, app: String): StoredAppAccess? = rows[userId to app]

    override fun listAll(): List<StoredAppAccess> = rows.values.sortedWith(compareBy({ it.app }, { it.username }))

    override fun grant(username: String, app: String, role: String): StoredAppAccess? {
        val userId = userIdOf(username) ?: return null
        val stored = rows[userId to app]?.copy(role = role)
            ?: StoredAppAccess(UUID.randomUUID(), username, app, role)
        rows[userId to app] = stored
        return stored
    }

    override fun revoke(id: UUID): Boolean {
        val key = rows.entries.firstOrNull { it.value.id == id }?.key ?: return false
        rows.remove(key)
        return true
    }

    /** Seed one grant directly, for grants the test user already holds. */
    fun put(userId: UUID, username: String, app: String, role: String) {
        rows[userId to app] = StoredAppAccess(UUID.randomUUID(), username, app, role)
    }

    fun reset() {
        rows.clear()
    }
}
