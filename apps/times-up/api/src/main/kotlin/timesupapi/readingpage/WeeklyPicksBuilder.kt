package timesupapi.readingpage

import timesupapi.articles.ArticleRepo
import timesupapi.highlights.ArticleHighlightRepo
import timesupapi.newsletter.sha256Hex
import timesupapi.platform.safeHttpUrl
import java.time.Instant
import java.util.UUID

private const val TOKEN_BYTES = 32
private const val MAX_PICKS = 25
private const val WINDOW_DAYS_W = 7L
private const val SECONDS_PER_DAY_W = 86_400L

/** Random bearer token for the public page link (stored only as a hash). */
internal fun newWeeklyToken(): String {
    val bytes = ByteArray(TOKEN_BYTES)
    java.security.SecureRandom().nextBytes(bytes)
    return bytes.joinToString("") { "%02x".format(it) }
}

private val SLUG_PATTERN_W: Regex = Regex("^[a-z0-9][a-z0-9-]{2,40}$")

/** Validate a weekly-picks slug (same shape as manual reading-page slugs). */
internal fun validateWeeklySlug(raw: String?): String {
    val slug = raw?.trim()?.lowercase().orEmpty()
    if (!SLUG_PATTERN_W.matches(slug)) {
        throw timesupapi.platform.ApiException(
            org.springframework.http.HttpStatus.BAD_REQUEST,
            "slug must be 3-41 chars of a-z, 0-9, -",
        )
    }
    return slug
}

/** Public path for a weekly page (served by the reading-page route). */
internal fun weeklyPublicPath(slug: String, token: String): String = "/reading/$slug?t=$token"

/** Builds one week's page from the user's highlights in the window. */
class WeeklyPicksBuilder(private val highlights: ArticleHighlightRepo, private val articles: ArticleRepo) {
    /** Unsaved page row for a fresh enable (token hash overwritten by caller). */
    fun newPage(userId: UUID, slug: String, now: Instant): PublishedPageEntity = PublishedPageEntity(
        userId = userId,
        slug = slug,
        title = "Weekly picks",
        html = "",
        boardId = null,
        tokenHash = sha256Hex(newWeeklyToken()),
        createdAt = now,
    )

    fun buildHtml(userId: UUID, slug: String, end: Instant): String {
        val start = end.minusSeconds(WINDOW_DAYS_W * SECONDS_PER_DAY_W)
        return weeklyPicksHtml(slug, windowLabel(start, end), entriesFor(userId, start, end))
    }

    private fun entriesFor(userId: UUID, start: Instant, end: Instant): List<WeeklyPickEntry> {
        val rows = highlights.findByUserIdAndCreatedAtBetweenOrderByCreatedAtDesc(userId, start, end)
            .take(MAX_PICKS)
        return rows.mapNotNull { highlight ->
            val article = articles.findById(highlight.articleId).orElse(null) ?: return@mapNotNull null
            WeeklyPickEntry(
                articleTitle = article.title,
                articleLink = article.link?.let { safeHttpUrl(it) },
                quote = highlight.quote,
                note = highlight.note,
                highlightedAtEpochMs = highlight.createdAt.toEpochMilli(),
            )
        }
    }
}
