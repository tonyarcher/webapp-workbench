package userapi.http

import userapi.accounts.OAuthStore
import userapi.accounts.StoredAuthCode
import userapi.accounts.StoredRefresh
import userapi.domain.OAuthClient
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

class FakeOAuthStore : OAuthStore {
    // Newest first, mirroring SigningKeyRepo.findAllByOrderByCreatedAtDesc: the signer
    // picks the newest EC key, so insertion order here must match JPA ordering.
    private val keys = mutableListOf<Pair<String, String>>()
    private val clients = ConcurrentHashMap<String, OAuthClient>()
    private val codes = ConcurrentHashMap<String, Pair<StoredAuthCode, Instant>>()
    private val refresh = ConcurrentHashMap<String, StoredRefresh>()
    private val refreshExp = ConcurrentHashMap<String, Instant>()

    fun putClient(client: OAuthClient) {
        clients[client.id] = client
    }

    override fun findClient(clientId: String): OAuthClient? = clients[clientId]

    override fun loadSigningJwk(): String? = keys.firstOrNull()?.second

    override fun loadSigningJwks(): List<String> = keys.map { it.second }

    override fun saveSigningJwk(kid: String, jwk: String) {
        if (keys.any { it.first == kid }) return
        keys.add(0, kid to jwk)
    }

    override fun insertAuthCode(
        codeHash: String,
        userId: UUID,
        clientId: String,
        redirectUri: String,
        codeChallenge: String,
        expiresAt: Instant,
        nonce: String,
    ) {
        codes[codeHash] = StoredAuthCode(userId, clientId, redirectUri, codeChallenge, nonce) to expiresAt
    }

    /**
     * Mirrors the store's conditional DELETE: a mismatch must leave the code in
     * place. Removing first and checking after would make a rejected attempt
     * destroy the code, which is the bug this fake exists to model.
     */

    // Mirrors the store's conditional DELETE: a mismatch must leave the code in
    // place. Removing first and checking after would make a rejected attempt
    // destroy the code, which is the bug this fake exists to model.
    override fun takeAuthCode(
        codeHash: String,
        now: Instant,
        clientId: String,
        redirectUri: String,
        codeChallenge: String,
        allowMissingChallenge: Boolean,
    ): StoredAuthCode? {
        val pair = codes[codeHash] ?: return null
        val row = pair.first
        if (!pair.second.isAfter(now)) return null
        if (row.clientId != clientId) return null
        if (row.redirectUri != redirectUri) return null
        val challengeOk = row.codeChallenge == codeChallenge ||
            (allowMissingChallenge && row.codeChallenge.isEmpty())
        if (!challengeOk) return null
        return codes.remove(codeHash)?.first
    }

    override fun insertRefresh(tokenHash: String, familyId: UUID, userId: UUID, clientId: String, expiresAt: Instant) {
        refresh[tokenHash] = StoredRefresh(familyId, userId, clientId, revoked = false)
        refreshExp[tokenHash] = expiresAt
    }

    override fun takeRefresh(tokenHash: String, now: Instant): StoredRefresh? {
        val exp = refreshExp[tokenHash] ?: return null
        if (!exp.isAfter(now)) return null
        val row = refresh[tokenHash] ?: return null
        if (row.revoked) return row.copy(revoked = true)
        refresh[tokenHash] = row.copy(revoked = true)
        return row.copy(revoked = false)
    }

    override fun revokeFamily(familyId: UUID) {
        refresh.replaceAll { _, v -> if (v.familyId == familyId) v.copy(revoked = true) else v }
    }

    /** Keep registered clients, drop issued keys, codes and refresh tokens. */
    fun reset() {
        keys.clear()
        codes.clear()
        refresh.clear()
        refreshExp.clear()
    }
}
