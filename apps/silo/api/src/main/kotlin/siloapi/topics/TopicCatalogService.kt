package siloapi.topics

import org.springframework.data.domain.PageRequest
import org.springframework.stereotype.Service
import siloapi.articles.ArticleEntity
import siloapi.articles.ArticleRepo
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.Locale

private const val TOPIC_WINDOW_DAYS = 30L
private const val RECENT_WINDOW_DAYS = 7L
private const val CANDIDATE_WINDOW = 2_000
private const val CATALOG_CAP = 160
private const val MIN_ARTICLES_PER_TOPIC = 2
private const val MAX_SAMPLE_TITLES = 3
private const val SOURCE_WEIGHT = 0.75
private const val RECENT_WEIGHT = 0.5

/** Derives a bounded topic catalog from recent slim article titles. */
@Service
class TopicCatalogService(private val articles: ArticleRepo) {
    internal var clock: Clock = Clock.systemUTC()

    fun topics(): List<StarterTopicJson> {
        val now = clock.instant()
        val since = now.minus(Duration.ofDays(TOPIC_WINDOW_DAYS))
        val rows = articles.findByPublishedAtGreaterThanEqualOrderByPublishedAtDesc(
            since,
            PageRequest.of(0, CANDIDATE_WINDOW),
        )
        val grouped = groupedByKey(rows)
        return grouped.mapNotNull { (key, members) -> toTopic(key, members, now) }
            .sortedWith(compareByDescending<StarterTopicJson> { it.importance }.thenBy { it.topicKey })
            .take(CATALOG_CAP)
    }

    private fun groupedByKey(rows: List<ArticleEntity>): Map<String, MutableList<ArticleEntity>> {
        val grouped = linkedMapOf<String, MutableList<ArticleEntity>>()
        for (article in rows) {
            for (key in TopicKeyExtractor.keys(article.title)) {
                grouped.getOrPut(key) { mutableListOf() }.add(article)
            }
        }
        return grouped
    }

    private fun toTopic(key: String, members: List<ArticleEntity>, now: Instant): StarterTopicJson? {
        if (members.size < MIN_ARTICLES_PER_TOPIC) return null
        val sources = sourcesOf(members)
        val sourceCount = sources.distinct().size
        val recent = now.minus(Duration.ofDays(RECENT_WINDOW_DAYS))
        val recentCount = members.count { it.publishedAt >= recent }
        val importance = members.size + sourceCount * SOURCE_WEIGHT + recentCount * RECENT_WEIGHT
        return StarterTopicJson(
            topicKey = key,
            label = TopicKeyExtractor.labelOf(key),
            articleCount = members.size,
            sourceCount = sourceCount,
            sampleTitles = sampleTitles(members),
            importance = importance,
            channel = dominantChannel(sources),
        )
    }

    private fun sourcesOf(members: List<ArticleEntity>): List<String> = members
        .map { it.domain?.takeIf { domain -> domain.isNotBlank() }?.lowercase(Locale.ROOT) ?: it.feedId.toString() }
        .filter { it.isNotBlank() }

    private fun dominantChannel(sources: List<String>): String = sources.groupingBy { it }.eachCount()
        .entries
        .sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key })
        .firstOrNull()
        ?.key
        .orEmpty()

    private fun sampleTitles(members: List<ArticleEntity>): List<String> = members.sortedByDescending { it.publishedAt }
        .map { it.title.trim() }
        .filter { it.isNotEmpty() }
        .distinct()
        .take(MAX_SAMPLE_TITLES)
}
