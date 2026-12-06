package timesupapi.articles
import java.time.LocalDate
import java.time.ZoneOffset

data class SearchOperators(
    val authors: List<String> = emptyList(),
    val feeds: List<String> = emptyList(),
    val folders: List<String> = emptyList(),
    val interests: List<String> = emptyList(),
    val topics: List<String> = emptyList(),
    val lengthBucket: String? = null,
    val hasImage: Boolean? = null,
    val isPopular: Boolean? = null,
    val afterMs: Long? = null,
    val beforeMs: Long? = null,
    val isStarred: Boolean? = null,
    val isUnread: Boolean? = null,
    val isRead: Boolean? = null,
    val hasVideo: Boolean? = null,
    val minReadMinutes: Int? = null,
    val headlineOnly: Boolean = false,
)

data class ParsedSearchQuery(val text: String, val tokens: List<String>, val operators: SearchOperators) {
    fun hasAnyOperator(): Boolean = hasCoreOperator() || hasFlagOperator()

    private fun hasCoreOperator(): Boolean = operators.authors.isNotEmpty() ||
        operators.feeds.isNotEmpty() ||
        operators.folders.isNotEmpty() ||
        operators.interests.isNotEmpty() ||
        operators.topics.isNotEmpty() ||
        operators.lengthBucket != null ||
        operators.afterMs != null ||
        operators.beforeMs != null

    private fun hasFlagOperator(): Boolean = operators.isStarred != null ||
        operators.isUnread != null ||
        operators.isRead != null ||
        operators.isPopular != null ||
        operators.hasVideo != null ||
        operators.hasImage != null ||
        operators.minReadMinutes != null

    /** Operators the server can enforce in the DB query. */
    fun hasEnforceableOperator(): Boolean = hasEnforceableCore() || hasEnforceableFlag()

    private fun hasEnforceableCore(): Boolean = operators.authors.isNotEmpty() ||
        operators.feeds.isNotEmpty() ||
        operators.folders.isNotEmpty() ||
        operators.interests.isNotEmpty() ||
        operators.afterMs != null ||
        operators.beforeMs != null

    private fun hasEnforceableFlag(): Boolean = operators.isStarred != null ||
        operators.isUnread != null ||
        operators.isRead != null ||
        operators.isPopular != null ||
        operators.hasImage != null
}

internal const val SEARCH_MAX_CHARS: Int = 2_048
internal const val SEARCH_MAX_TOKENS: Int = 32
internal const val SEARCH_MAX_TOKEN_CHARS: Int = 128
internal const val SEARCH_MAX_OPERATOR_TERMS: Int = 16

private val OPERATOR_RE =
    Regex(
        """(^|\s)(author|feed|folder|interest|topic|len|after|before|has|is|min|in):(?:"([^"]+)"|(\S+))""",
        RegexOption.IGNORE_CASE,
    )

private fun parseDateStartMs(raw: String): Long? = try {
    LocalDate.parse(raw.trim()).atStartOfDay().toInstant(ZoneOffset.UTC).toEpochMilli()
} catch (_: Exception) {
    null
}

private fun parseDateEndMs(raw: String): Long? = try {
    LocalDate.parse(raw.trim()).plusDays(1).atStartOfDay().toInstant(ZoneOffset.UTC).toEpochMilli() - 1
} catch (_: Exception) {
    null
}

private fun parseMinRead(raw: String): Int? {
    val m =
        Regex("""^(\d+)(?:m|min|mins|minute|minutes)?$""", RegexOption.IGNORE_CASE).matchEntire(raw.trim())
            ?: return null
    return m.groupValues[1].toIntOrNull()?.coerceAtLeast(0)
}

class OperatorState {
    val authors = mutableListOf<String>()
    val feeds = mutableListOf<String>()
    val folders = mutableListOf<String>()
    val interests = mutableListOf<String>()
    var afterMs: Long? = null
    var beforeMs: Long? = null
    var isStarred: Boolean? = null
    var isUnread: Boolean? = null
    var isRead: Boolean? = null
    var hasVideo: Boolean? = null
    var hasImage: Boolean? = null
    var isPopular: Boolean? = null
    val topics = mutableListOf<String>()
    var lengthBucket: String? = null
    var minReadMinutes: Int? = null
    var headlineOnly = false

    fun toOperators(): SearchOperators = SearchOperators(
        authors = authors.distinct().take(SEARCH_MAX_OPERATOR_TERMS),
        feeds = feeds.distinct().take(SEARCH_MAX_OPERATOR_TERMS),
        folders = folders.distinct().take(SEARCH_MAX_OPERATOR_TERMS),
        interests = interests.distinct().take(SEARCH_MAX_OPERATOR_TERMS),
        topics = topics.distinct().take(SEARCH_MAX_OPERATOR_TERMS),
        lengthBucket = lengthBucket,
        hasImage = hasImage,
        isPopular = isPopular,
        afterMs = afterMs,
        beforeMs = beforeMs,
        isStarred = isStarred,
        isUnread = isUnread,
        isRead = isRead,
        hasVideo = hasVideo,
        minReadMinutes = minReadMinutes,
        headlineOnly = headlineOnly,
    )
}

fun parseSearchQueryText(query: String): ParsedSearchQuery {
    val bounded = query.take(SEARCH_MAX_CHARS)
    val state = OperatorState()
    val text = StringBuffer()
    var last = 0
    for (m in OPERATOR_RE.findAll(bounded)) {
        text.append(bounded.substring(last, m.range.first))
        val lead = m.groupValues[1]
        val value = (m.groupValues[3].ifEmpty { m.groupValues[4] }).trim().take(SEARCH_MAX_TOKEN_CHARS)
        if (value.isNotEmpty()) applyOperator(m.groupValues[2].lowercase(), value, state)
        text.append(lead)
        last = m.range.last + 1
    }
    text.append(bounded.substring(last))
    val cleaned = text.toString().replace(Regex("""\s+"""), " ").trim()
    val tokens = cleaned.lowercase()
        .split(Regex("[^a-z0-9]+"))
        .filter { it.length in 2..SEARCH_MAX_TOKEN_CHARS }
        .distinct()
        .take(SEARCH_MAX_TOKENS)
    return ParsedSearchQuery(text = cleaned, tokens = tokens, operators = state.toOperators())
}

private fun applyOperator(key: String, value: String, state: OperatorState) {
    when (key) {
        "in" -> if (value.equals("headline", ignoreCase = true)) state.headlineOnly = true
        else -> applyOtherOperator(key, value, state)
    }
}

private fun applyOtherOperator(key: String, value: String, state: OperatorState) {
    when (key) {
        "author" -> state.authors.add(value)
        "feed" -> state.feeds.add(value)
        "folder" -> state.folders.add(value)
        "interest" -> state.interests.add(value)
        else -> if (!applyFacetOperator(key, value, state)) applyFlagOperator(key, value, state)
    }
}

private fun applyFacetOperator(key: String, value: String, state: OperatorState): Boolean = when (key) {
    "topic" -> {
        state.topics.add(value)
        true
    }

    "len" -> {
        state.lengthBucket = normalizeLengthBucket(value) ?: state.lengthBucket
        true
    }

    "after" -> {
        state.afterMs = parseDateStartMs(value) ?: state.afterMs
        true
    }

    "before" -> {
        state.beforeMs = parseDateEndMs(value) ?: state.beforeMs
        true
    }

    else -> false
}
private fun applyFlagOperator(key: String, value: String, state: OperatorState) {
    when (key) {
        "has" -> applyHasOperator(value, state)
        "is" -> applyIsOperator(value, state)
        "min" -> state.minReadMinutes = parseMinValue(value)
    }
}

private fun applyIsOperator(value: String, state: OperatorState) {
    when (value.lowercase()) {
        "starred" -> state.isStarred = true

        "unread" -> {
            state.isUnread = true
            state.isRead = null
        }

        "read" -> {
            state.isRead = true
            state.isUnread = null
        }

        "popular" -> state.isPopular = true
    }
}

private fun parseMinValue(value: String): Int? {
    val rt = Regex("""^readtime(?::|=)?(\d+)$""", RegexOption.IGNORE_CASE).matchEntire(value)
    return if (rt != null) rt.groupValues[1].toIntOrNull() else parseMinRead(value)
}
