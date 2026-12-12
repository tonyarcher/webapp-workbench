package timesupapi.highlights

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.articles.ArticleRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.interests.SourceRepo
import timesupapi.platform.ApiException
import java.util.UUID

private val HIGHLIGHT_COLORS: Set<String> = setOf("yellow", "green", "blue", "pink")
private const val MAX_QUOTE_CHARS: Int = 4000
private const val MAX_CONTEXT_CHARS: Int = 128
private const val MAX_NOTE_CHARS: Int = 4000

/**
 * C5 user highlights and margin notes. One row per highlighted passage,
 * anchored by exact quote plus neighboring context so the client can
 * re-locate it after a re-render. Notes sync per user; every read is
 * ownership-scoped (article in the reader's feeds, highlight owned).
 */
@Service
class HighlightsService(
    private val highlights: ArticleHighlightRepo,
    private val articles: ArticleRepo,
    private val subs: SubscriptionRepo,
    private val sources: SourceRepo,
) {
    fun listByArticle(userId: UUID, articleId: String): List<HighlightJson> {
        requireOwnedArticle(userId, articleId)
        return highlights.findByUserIdAndArticleIdOrderByCreatedAtAsc(userId, articleId).map { it.toJson() }
    }

    @Transactional
    fun create(userId: UUID, articleId: String, body: CreateHighlightBody): HighlightJson {
        requireOwnedArticle(userId, articleId)
        val quote = body.quote.trim()
        if (quote.isEmpty() || quote.length > MAX_QUOTE_CHARS) {
            throw ApiException(HttpStatus.BAD_REQUEST, "quote is required")
        }
        val entity = ArticleHighlightEntity(
            userId = userId,
            articleId = articleId,
            quote = quote,
            prefix = trimOrNull(body.prefix, MAX_CONTEXT_CHARS),
            suffix = trimOrNull(body.suffix, MAX_CONTEXT_CHARS),
            color = validatedColor(body.color),
            note = trimOrNull(body.note, MAX_NOTE_CHARS),
        )
        return highlights.save(entity).toJson()
    }

    @Transactional
    fun update(userId: UUID, articleId: String, highlightId: UUID, body: UpdateHighlightBody): HighlightJson {
        val entity = ownedHighlight(userId, articleId, highlightId)
        body.color?.let { entity.color = validatedColor(it) }
        body.note?.let { entity.note = trimOrNull(it, MAX_NOTE_CHARS) }
        return highlights.save(entity).toJson()
    }

    @Transactional
    fun delete(userId: UUID, articleId: String, highlightId: UUID) {
        val entity = ownedHighlight(userId, articleId, highlightId)
        highlights.delete(entity)
    }

    fun notes(userId: UUID): List<NoteJson> = highlights.notesForUser(userId).map { row ->
        NoteJson(
            id = row.highlightId.toString(),
            articleId = row.articleId,
            quote = row.quote,
            prefix = row.prefix,
            suffix = row.suffix,
            color = row.color,
            note = row.note,
            createdAt = row.createdAt.toEpochMilli(),
            articleTitle = row.articleTitle,
            feedId = row.feedId.toString(),
            feedTitle = row.feedTitle,
            publishedAt = row.publishedAt.toEpochMilli(),
        )
    }

    private fun ownedHighlight(userId: UUID, articleId: String, highlightId: UUID): ArticleHighlightEntity {
        val entity = highlights.findByIdAndUserId(highlightId, userId)
        if (entity == null || entity.userId != userId || entity.articleId != articleId) {
            throw ApiException(HttpStatus.NOT_FOUND, "highlight not found")
        }
        return entity
    }

    private fun requireOwnedArticle(userId: UUID, articleId: String) {
        val ownedFeedIds =
            (subs.findFeedIdsByUserId(userId) + sources.findByUserId(userId).mapNotNull { it.feedId }).toSet()
        val article = articles.findById(articleId).orElse(null)
        if (article == null || article.feedId !in ownedFeedIds) {
            throw ApiException(HttpStatus.NOT_FOUND, "article not found")
        }
    }

    private fun validatedColor(raw: String): String {
        val color = raw.trim().lowercase()
        if (color !in HIGHLIGHT_COLORS) throw ApiException(HttpStatus.BAD_REQUEST, "unknown highlight color")
        return color
    }

    private fun trimOrNull(raw: String?, maxChars: Int): String? = raw?.trim()?.take(maxChars)?.ifBlank { null }

    private fun ArticleHighlightEntity.toJson(): HighlightJson = HighlightJson(
        id = id?.toString() ?: "",
        articleId = articleId,
        quote = quote,
        prefix = prefix,
        suffix = suffix,
        color = color,
        note = note,
        createdAt = createdAt.toEpochMilli(),
    )
}
