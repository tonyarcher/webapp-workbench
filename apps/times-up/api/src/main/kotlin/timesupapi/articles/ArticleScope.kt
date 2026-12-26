package timesupapi.articles
import timesupapi.platform.PAGE_LIMIT_DEFAULT
import timesupapi.platform.isUuid
import java.util.UUID

/** Clamp for a request scope hint. */
private const val MIN_SCOPE = 1

/** Default article pagination cap; priority scans stay bounded by this too. */
private const val MAX_SCOPE = 500

sealed class ArticleScope {
    data object All : ArticleScope()
    data class Feed(val id: UUID) : ArticleScope()
    data class Folder(val id: UUID) : ArticleScope()
    data class Board(val id: UUID) : ArticleScope()
}

enum class ArticleSort { NEWEST, OLDEST, HOT, NEED }

fun parseArticleScope(raw: String): ArticleScope {
    if (raw == "all") return ArticleScope.All
    prefixedUuid(raw, "feed:")?.let { return ArticleScope.Feed(it) }
    prefixedUuid(raw, "folder:")?.let { return ArticleScope.Folder(it) }
    prefixedUuid(raw, "board:")?.let { return ArticleScope.Board(it) }
    throw IllegalArgumentException("invalid scope")
}

private fun prefixedUuid(raw: String, prefix: String): UUID? {
    if (!raw.startsWith(prefix)) return null
    val id = raw.removePrefix(prefix)
    if (!isUuid(id)) throw IllegalArgumentException("invalid ${prefix.trimEnd(':')} id")
    return UUID.fromString(id)
}

fun parseArticleSort(raw: String?): ArticleSort = when (raw) {
    "oldest" -> ArticleSort.OLDEST
    "hot" -> ArticleSort.HOT
    "need" -> ArticleSort.NEED
    else -> ArticleSort.NEWEST
}

fun clampPageLimit(raw: Double?): Int {
    if (raw == null || !raw.isFinite()) return PAGE_LIMIT_DEFAULT
    return minOf(MAX_SCOPE, maxOf(MIN_SCOPE, raw.toInt()))
}
