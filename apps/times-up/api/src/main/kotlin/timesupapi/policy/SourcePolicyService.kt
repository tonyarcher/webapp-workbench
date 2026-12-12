package timesupapi.policy

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.platform.ApiException
import java.util.UUID

internal val KNOWN_KINDS: Set<String> = setOf(
    "rss",
    "scrape",
    "browser",
    "activitypub",
    "atprotocol",
    "youtube",
    "reddit",
    "newsletter",
)

private const val MAX_HOST_ENTRIES = 50
private const val MAX_KIND_ENTRIES = 8
private const val MAX_ENTRY_CHARS = 253

/**
 * Per-user follow-time rules. The feed pool is global and fetched once, so
 * these govern what this user may add (and which connector classes they may
 * use), enforced at every follow entry point — not the shared poller.
 */
@Service
class SourcePolicyService(private val repo: SourcePolicyRepo) {
    fun policyFor(userId: UUID): SourcePolicyJson {
        val row = repo.findById(userId).orElse(null)
        return SourcePolicyJson(
            deniedHosts = parseList(row?.deniedHosts.orEmpty()),
            allowedHosts = parseList(row?.allowedHosts.orEmpty()),
            pausedKinds = parseList(row?.pausedKinds.orEmpty()),
        )
    }

    @Transactional
    fun update(userId: UUID, denied: List<String>, allowed: List<String>, paused: List<String>): SourcePolicyJson {
        val kinds = paused.map { it.trim().lowercase() }.filter { it.isNotEmpty() }
        val unknown = kinds.filter { it !in KNOWN_KINDS }
        if (unknown.isNotEmpty()) {
            throw ApiException(HttpStatus.BAD_REQUEST, "unknown connector kind: " + unknown.first())
        }
        if (kinds.size > MAX_KIND_ENTRIES) throw ApiException(HttpStatus.BAD_REQUEST, "too many paused kinds")
        val row = repo.findById(userId).orElseGet { SourcePolicyEntity(userId = userId) }
        row.deniedHosts = normalizeHosts(denied)
        row.allowedHosts = normalizeHosts(allowed)
        row.pausedKinds = kinds.distinct().joinToString(",")
        repo.save(row)
        return policyFor(userId)
    }

    /** Reject a follow this user's policy forbids. Host may be null for
     *  handle-based kinds, where only the paused-kind check applies. */
    fun checkFollow(userId: UUID, kind: String, host: String?) {
        val row = repo.findById(userId).orElse(null) ?: return
        if (kind in parseList(row.pausedKinds)) {
            throw ApiException(HttpStatus.FORBIDDEN, "connector paused: $kind")
        }
        val normalizedHost = host?.trim()?.lowercase()?.trimEnd('.')?.takeIf { it.isNotEmpty() } ?: return
        checkHostAllowed(row, normalizedHost)
    }

    private fun checkHostAllowed(row: SourcePolicyEntity, host: String) {
        if (matchesAny(host, parseList(row.deniedHosts))) {
            throw ApiException(HttpStatus.FORBIDDEN, "domain denied: $host")
        }
        val allowed = parseList(row.allowedHosts)
        if (allowed.isNotEmpty() && !matchesAny(host, allowed)) {
            throw ApiException(HttpStatus.FORBIDDEN, "domain not allowed: $host")
        }
    }

    private fun normalizeHosts(values: List<String>): String {
        val hosts = values.flatMap { it.split(Regex("[,;\\s]+")) }
            .map { normalizeHost(it) }
            .filter { it.isNotEmpty() }
            .distinct()
        if (hosts.size > MAX_HOST_ENTRIES) throw ApiException(HttpStatus.BAD_REQUEST, "too many host entries")
        if (hosts.any { it.length > MAX_ENTRY_CHARS }) {
            throw ApiException(HttpStatus.BAD_REQUEST, "host entry too long")
        }
        return hosts.joinToString(",")
    }

    private fun normalizeHost(raw: String): String {
        val noScheme = raw.trim().lowercase().substringAfter("://")
        val hostPort = noScheme.substringBefore('/')
        val bare = if (hostPort.startsWith("[")) hostPort else hostPort.substringBefore(':')
        return bare.trimEnd('.').trimStart('.')
    }

    /** True when the user paused this connector kind. */
    fun isPaused(userId: UUID, kind: String): Boolean {
        val row = repo.findById(userId).orElse(null) ?: return false
        return kind in parseList(row.pausedKinds)
    }

    private fun matchesAny(host: String, entries: List<String>): Boolean =
        entries.any { host == it || host.endsWith(".$it") }

    private fun parseList(raw: String): List<String> = raw.split(',').map { it.trim() }.filter { it.isNotEmpty() }
}
