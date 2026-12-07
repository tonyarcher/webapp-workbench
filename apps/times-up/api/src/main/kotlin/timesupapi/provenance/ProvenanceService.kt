package timesupapi.provenance

import org.springframework.stereotype.Service
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleRepo
import timesupapi.clusters.ArticleTopicRepo
import timesupapi.feeds.FeedRepo
import java.util.UUID

private const val MAX_OTHER_SOURCES = 5
private const val MAX_LINKED_ENTITIES = 8
private const val TOPIC_PREFIX = "phrase:"

/**
 * Reads learned provenance metadata for one already-authorized article row.
 * No body or full excerpt is read here: article text was consumed once by
 * [ArticleEvidenceExtractor] and is disposable afterwards.
 */
@Service
class ProvenanceService(
    private val feeds: FeedRepo,
    private val evidence: ArticleEvidenceRepo,
    private val articles: ArticleRepo,
    private val topics: ArticleTopicRepo,
) {
    fun load(article: ArticleEntity, feedIds: Collection<UUID>): ArticleProvenanceJson {
        val rows = evidence.findByArticleIdOrderByKindAscIdAsc(article.id)
        val titles = feedTitles(listOf(article.feedId) + otherRows(article, feedIds).map { it.feedId })
        return ArticleProvenanceJson(
            articleId = article.id,
            source = sourceRow(article, titles),
            quotes = rows.filter { it.kind == "quote" }.map(::toJson),
            figures = rows.filter { it.kind == "figure" }.map(::toJson),
            entities = entitiesFor(article),
            otherSources = otherRows(article, feedIds).map { sourceRow(it, titles) },
        )
    }

    /**
     * The same story carried by another subscribed feed. Only rows the reader
     * could already open are listed, so this never widens what they can see.
     */
    private fun otherRows(article: ArticleEntity, feedIds: Collection<UUID>): List<ArticleEntity> {
        // normalizeLink falls back to the raw URL on parse failure, so a blank
        // value is not a shared-story key.
        val normLink = article.normLink?.takeUnless { it.isBlank() } ?: return emptyList()
        if (feedIds.isEmpty()) return emptyList()
        return articles.findByNormLinkAndFeedIdIn(normLink, feedIds)
            .filter { it.id != article.id }
            .sortedBy { it.fetchedAt }
            .take(MAX_OTHER_SOURCES)
    }

    /** Author and topic dossiers this row belongs to, keyed like the M2 index. */
    private fun entitiesFor(article: ArticleEntity): List<LinkedEntityJson> {
        val author = article.author?.trim().orEmpty()
        val authorLink = if (author.isEmpty()) {
            emptyList()
        } else {
            listOf(
                LinkedEntityJson("author:$author", "author", author),
            )
        }
        val topicLinks = topics.findByArticleId(article.id).map { it.topicKey.removePrefix(TOPIC_PREFIX) }
            .filter { !it.startsWith("link:") && !it.contains("://") }
            .distinct()
            .map { LinkedEntityJson("topic:$it", "topic", it) }
        return (authorLink + topicLinks).distinctBy { it.key }.take(MAX_LINKED_ENTITIES)
    }

    private fun feedTitles(feedIds: Collection<UUID>): Map<UUID, String> =
        feeds.findAllById(feedIds.distinct()).associate { it.id!! to it.title }

    private fun sourceRow(article: ArticleEntity, titles: Map<UUID, String>) = SourceRowJson(
        articleId = article.id,
        feedId = article.feedId.toString(),
        feedTitle = titles[article.feedId].orEmpty(),
        sourceKind = article.sourceKind,
        connectorId = article.connectorId,
        connectorVersion = article.connectorVersion,
        fetchMode = article.fetchMode,
        canonicalUrl = article.canonicalUrl,
        sourceUrl = article.sourceUrl,
        fetchedAt = article.fetchedAt.toEpochMilli(),
    )

    private fun toJson(e: ArticleEvidenceEntity) = EvidenceJson(e.id, e.articleId, e.kind, e.evidenceText)
}
