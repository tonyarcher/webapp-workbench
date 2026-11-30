package timesupapi.interests

import java.time.Instant
import java.util.Locale
import java.util.UUID

internal fun toEntity(userId: UUID, rule: MuteRuleJson, now: Instant) = MuteRuleEntity(
    userId = userId,
    terms = rule.terms.joinToString("\n"),
    matchTarget = rule.match,
    enabled = rule.enabled,
    scopeKind = rule.scope.kind,
    scopeFolders = if (rule.scope.kind == "folders") rule.scope.folderIds.joinToString(",") else null,
    clientId = rule.id,
    createdAt = now,
    updatedAt = now,
)

internal fun toJson(rule: MuteRuleEntity) = MuteRuleJson(
    id = rule.clientId ?: rule.id.toString(),
    terms = rule.terms.lines().map(String::trim).filter { it.isNotEmpty() },
    match = rule.matchTarget,
    enabled = rule.enabled,
    scope = if (rule.scopeKind == "folders") {
        MuteScopeJson("folders", rule.scopeFolders?.split(",")?.filter { it.isNotEmpty() }.orEmpty())
    } else {
        MuteScopeJson("all")
    },
)

internal fun ruleMatches(rule: MuteRuleEntity, title: String, body: String?, folderIds: Set<UUID>): Boolean {
    if (rule.scopeKind == "folders") {
        val scoped = rule.scopeFolders?.split(",")?.mapNotNull { value ->
            runCatching { UUID.fromString(value) }.getOrNull()
        }?.toSet().orEmpty()
        if (scoped.intersect(folderIds).isEmpty()) return false
    }
    val haystack = when (rule.matchTarget) {
        "title" -> title
        "body" -> body.orEmpty()
        else -> title + " " + body.orEmpty()
    }.lowercase(Locale.ROOT)
    return rule.terms.lines().any { it.isNotBlank() && haystack.contains(it.trim().lowercase(Locale.ROOT)) }
}
