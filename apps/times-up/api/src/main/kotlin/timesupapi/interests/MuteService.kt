package timesupapi.interests

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.feeds.FolderRepo
import timesupapi.platform.ApiException
import java.time.Clock
import java.util.UUID

private const val MAX_RULES = 100
private const val MAX_TERMS = 50
private const val MAX_TERM_LENGTH = 200
private const val MAX_CLIENT_ID = 100

data class MuteRuleJson(
    val id: String? = null,
    val terms: List<String>,
    val match: String,
    val mode: String = "plain",
    val enabled: Boolean,
    val scope: MuteScopeJson,
)

data class MuteScopeJson(val kind: String, val folderIds: List<String> = emptyList())
data class MuteRulesResponse(val version: Long, val rules: List<MuteRuleJson>)
data class MuteSyncRequest(val expectedVersion: Long, val rules: List<MuteRuleJson>)
data class MuteConflictResponse(
    val error: String = "mute rules changed",
    val version: Long,
    val rules: List<MuteRuleJson>,
)
class MuteSyncConflictException(val response: MuteConflictResponse) : RuntimeException("mute rules changed")

@Service
class MuteService(
    private val repo: MuteRuleRepo,
    private val states: MuteRuleStateRepo,
    private val folders: FolderRepo,
) {
    internal var clock: Clock = Clock.systemUTC()

    fun snapshot(userId: UUID): MuteRulesResponse =
        MuteRulesResponse(states.findByUserId(userId)?.version ?: 0, list(userId).map(::toJson))

    @Transactional
    fun sync(userId: UUID, expectedVersion: Long, rules: List<MuteRuleJson>): MuteRulesResponse {
        val state = states.findByUserId(userId)
        val current = state?.version ?: 0
        if (expectedVersion != current) {
            val snapshot = snapshot(userId)
            throw MuteSyncConflictException(MuteConflictResponse(version = snapshot.version, rules = snapshot.rules))
        }
        validateRules(userId, rules)
        repo.deleteByUserId(userId)
        repo.flush()
        rules.forEach { rule -> repo.save(toEntity(userId, rule, clock.instant())) }
        val target = state ?: MuteRuleStateEntity(userId = userId)
        target.version = current + 1
        target.updatedAt = clock.instant()
        states.save(target)
        return snapshot(userId)
    }

    fun list(userId: UUID): List<MuteRuleEntity> = repo.findByUserId(userId)

    fun veto(
        userId: UUID,
        articleTitle: String,
        articleBody: String?,
        author: String?,
        domain: String?,
        folderIds: Set<UUID>,
    ): Boolean = list(userId).filter { it.enabled }.any {
        ruleMatches(it, articleTitle, articleBody, author, domain, folderIds)
    }

    private fun validateRules(userId: UUID, rules: List<MuteRuleJson>) {
        if (rules.size > MAX_RULES) invalid("too many mute rules")
        val ids = mutableSetOf<String>()
        for (rule in rules) {
            validateRule(userId, rule)
            rule.id?.let { if (!ids.add(it)) invalid("duplicate mute rule id") }
        }
    }

    private fun validateRule(userId: UUID, rule: MuteRuleJson) {
        if (rule.match !in setOf("title", "body", "either", "author", "domain")) invalid("invalid mute match")
        if (rule.mode !in setOf("plain", "pattern")) invalid("invalid mute mode")
        if (rule.terms.isEmpty() || rule.terms.size > MAX_TERMS) invalid("invalid mute terms")
        if (rule.terms.any { it.isBlank() || it.length > MAX_TERM_LENGTH }) invalid("invalid mute term")
        validateId(rule.id)
        if (rule.scope.kind !in setOf("all", "folders")) invalid("invalid mute scope")
        if (rule.scope.kind == "folders") validateFolders(userId, rule.scope.folderIds)
    }

    private fun validateId(id: String?) {
        if (id != null && (id.isBlank() || id.length > MAX_CLIENT_ID)) invalid("invalid mute rule id")
    }

    private fun validateFolders(userId: UUID, rawIds: List<String>) {
        if (rawIds.isEmpty()) invalid("folder scope requires folders")
        val ids = rawIds.map(::parseUuid).distinct()
        if (folders.findByUserIdAndIdIn(userId, ids).size != ids.size) invalid("unknown folder in mute scope")
    }

    private fun parseUuid(raw: String): UUID = try {
        UUID.fromString(raw)
    } catch (_: IllegalArgumentException) {
        invalid("invalid folder id")
    }

    private fun invalid(message: String): Nothing = throw ApiException(HttpStatus.BAD_REQUEST, message)
}
