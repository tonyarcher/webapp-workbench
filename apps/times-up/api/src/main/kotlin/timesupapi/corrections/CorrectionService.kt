package timesupapi.corrections
import org.springframework.data.domain.PageRequest
import org.springframework.stereotype.Service
import timesupapi.articles.ArticleRepo
import timesupapi.feeds.FeedRepo
import java.time.Duration
import java.time.Instant
import java.util.UUID

private const val SCAN_LIMIT = 500
private const val MAX_LIMIT = 100

@Service
class CorrectionService(private val articles: ArticleRepo, private val feeds: FeedRepo) {
    fun recent(
        feedIds: Collection<UUID>,
        hours: Long,
        limit: Int,
        now: Instant = Instant.now(),
    ): List<CorrectionJson> {
        if (feedIds.isEmpty()) return emptyList()
        val since = now.minus(Duration.ofHours(hours.coerceIn(1, 720)))
        val rows = articles.findByFeedIdInAndPublishedAtGreaterThanEqualOrderByPublishedAtDesc(
            feedIds,
            since,
            PageRequest.of(0, SCAN_LIMIT),
        )
        if (rows.isEmpty()) return emptyList()
        val titles = feeds.findAllById(rows.map { it.feedId }.distinct()).associate { it.id!! to it.title }
        return rows.mapNotNull { article ->
            val hit =
                CorrectionPatterns.detect(article.title, article.summary, article.excerpt) ?: return@mapNotNull null
            CorrectionJson(
                articleId = article.id,
                title = article.title,
                link = article.link,
                feedTitle = titles[article.feedId],
                kind = hit.kind,
                matched = hit.matched,
                snippet = hit.snippet,
                publishedAt = article.publishedAt.toEpochMilli(),
            )
        }.take(limit.coerceIn(1, MAX_LIMIT))
    }
}
