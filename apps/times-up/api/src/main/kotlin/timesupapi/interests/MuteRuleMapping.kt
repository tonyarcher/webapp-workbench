package timesupapi.interests

import java.time.Instant
import java.util.Locale
import java.util.UUID

internal fun toEntity(userId: UUID, rule: MuteRuleJson, now: Instant) = MuteRuleEntity(
    userId = userId,
    terms = rule.terms.joinToString("\n"),
    matchTarget = rule.match,
    matchMode = rule.mode,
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
    mode = rule.matchMode,
    enabled = rule.enabled,
    scope = if (rule.scopeKind == "folders") {
        MuteScopeJson("folders", rule.scopeFolders?.split(",")?.filter { it.isNotEmpty() }.orEmpty())
    } else {
        MuteScopeJson("all")
    },
)

internal fun ruleMatches(
    rule: MuteRuleEntity,
    title: String,
    body: String?,
    author: String?,
    domain: String?,
    folderIds: Set<UUID>,
): Boolean {
    if (rule.scopeKind == "folders") {
        val scoped = rule.scopeFolders?.split(",")?.mapNotNull { value ->
            runCatching { UUID.fromString(value) }.getOrNull()
        }?.toSet().orEmpty()
        if (scoped.intersect(folderIds).isEmpty()) return false
    }
    val haystack = when (rule.matchTarget) {
        "title" -> title
        "body" -> body.orEmpty()
        "author" -> author.orEmpty()
        "domain" -> domain.orEmpty()
        else -> title + " " + body.orEmpty()
    }.lowercase(Locale.ROOT)
    return rule.terms.lines().any { termMatches(it, haystack, rule.matchMode) }
}

private fun termMatches(rawTerm: String, haystack: String, mode: String): Boolean {
    val term = rawTerm.trim().lowercase(Locale.ROOT)
    if (term.isBlank()) return false
    return if (mode == "pattern") haystack.matchesGlob(term) else haystack.contains(term)
}

private fun String.matchesGlob(pattern: String): Boolean {
    val regex = buildString {
        append("^.*")
        for (ch in pattern) {
            when (ch) {
                '*' -> append(".*")
                '?' -> append('.')
                else -> append(Regex.escape(ch.toString()))
            }
        }
        append(".*$")
    }
    return runCatching { Regex(regex, RegexOption.DOT_MATCHES_ALL).containsMatchIn(this) }.getOrDefault(false)
}
