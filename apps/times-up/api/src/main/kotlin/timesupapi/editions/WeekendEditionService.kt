package timesupapi.editions

import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Sort
import org.springframework.stereotype.Service
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleListQuery
import timesupapi.articles.ArticleRepo
import timesupapi.articles.ArticleStateRepo
import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.interests.SourceRepo
import java.time.Duration
import java.time.Instant
import java.util.UUID

const val WEEKEND_MODEL: String = "weekend-edition"

private const val WEEKEND_WINDOW_DAYS: Long = 7
private const val BIGGEST_CLUSTERS: Int = 5
private const val CLUSTER_ARTICLES: Int = 8
private const val STARRED_MAX: Int = 8
private const val LONGFORM_MIN_WORDS: Int = 4000
private const val LONGFORM_MAX: Int = 8
private const val DEEP_READS: Int = 3
private const val DEEP_CANDIDATE_CAP: Int = DEEP_READS * 4

/**
 * K5 weekend review edition. A longer, deterministic assembly over the last
 * seven days: the biggest topic clusters (B7 identity), the reader's starred
 * gems from the week, unfinished longform worth an hour, and three suggested
 * deep reads. Persisted in the usual edition shape so the brief view renders
 * it like any other paper; private unless the reader shares it later.
 */
@Service
class WeekendEditionService(
    private val clusters: TopicClusterRepo,
    private val members: TopicClusterMemberRepo,
    private val states: ArticleStateRepo,
    private val articles: ArticleRepo,
    private val articleQuery: ArticleListQuery,
    private val editions: EditionRepo,
    private val subs: SubscriptionRepo,
    private val sources: SourceRepo,
) {
    private val mapper = ObjectMapper()

    fun buildWeekendEdition(userId: UUID, now: Instant): EditionEntity {
        val windowStart = now.minus(Duration.ofDays(WEEKEND_WINDOW_DAYS))
        val feedIds =
            (subs.findFeedIdsByUserId(userId) + sources.findByUserId(userId).mapNotNull { it.feedId }).distinct()
        val sections = assembleSections(userId, windowStart, feedIds)
        return persistWeekend(userId, windowStart, now, sections)
    }

    private fun assembleSections(userId: UUID, windowStart: Instant, feedIds: List<UUID>): List<EditionSectionJson> {
        val clusterGroups = biggestClusterArticles(feedIds.toSet())
        val starred = starredThisWeek(userId, windowStart, feedIds.toSet())
        val longform = if (feedIds.isEmpty()) {
            emptyList()
        } else {
            articles.longformCandidates(userId, feedIds, LONGFORM_MIN_WORDS, PageRequest.of(0, LONGFORM_MAX))
        }
        val usedIds = (clusterGroups.flatten() + starred + longform).map { it.id }.toSet()
        val deepReads = if (feedIds.isEmpty()) {
            emptyList()
        } else {
            articles.deepReadCandidates(userId, feedIds, windowStart, PageRequest.of(0, DEEP_CANDIDATE_CAP))
                .filter { it.id !in usedIds }.take(DEEP_READS)
        }
        val excerpts = articleQuery.findExcerpts(usedIds + deepReads.map { it.id })
        return clusterAndStarredSections(clusterGroups, starred, excerpts) +
            longformAndDeepSections(longform, deepReads, excerpts)
    }

    private fun clusterAndStarredSections(
        clusterGroups: List<List<ArticleEntity>>,
        starred: List<ArticleEntity>,
        excerpts: Map<String, String>,
    ): List<EditionSectionJson> = listOfNotNull(
        section(
            "weekend-clusters",
            "Biggest stories this week",
            clusterGroups.flatten(),
            excerpts,
            clusterGroups.size,
        ),
        section("weekend-starred", "Your starred gems", starred, excerpts),
    )

    private fun longformAndDeepSections(
        longform: List<ArticleEntity>,
        deepReads: List<ArticleEntity>,
        excerpts: Map<String, String>,
    ): List<EditionSectionJson> = listOfNotNull(
        section("weekend-longform", "Worth an hour", longform, excerpts),
        section("weekend-deep", "Three deep reads", deepReads, excerpts),
    )

    private fun persistWeekend(
        userId: UUID,
        windowStart: Instant,
        now: Instant,
        sections: List<EditionSectionJson>,
    ): EditionEntity {
        val tiers = EditionTiering.tiersFor(sections)
        val body = mapper.writeValueAsString(
            mapOf(
                "sections" to sections,
                "tiers" to tiers,
                "opinion" to null,
                "generatedAt" to now.toEpochMilli(),
                "model" to WEEKEND_MODEL,
                "deltaSince" to false,
            ),
        )
        val row = EditionEntity(
            windowStart = windowStart,
            windowEnd = now,
            status = EDITION_READY,
            body = body,
            model = WEEKEND_MODEL,
            userId = userId,
        )
        val saved = editions.save(row)
        editions.deleteOld(userId, EDITION_KEEP)
        return saved
    }

    private fun biggestClusterArticles(ownedFeedIds: Set<UUID>): List<List<ArticleEntity>> {
        val top = clusters.findAll(Sort.by(Sort.Direction.DESC, "memberCount")).take(BIGGEST_CLUSTERS)
        val memberIds = top.flatMap {
            members.findByClusterId(it.id).take(CLUSTER_ARTICLES).map { member -> member.articleId }
        }
        val byId = articlesById(memberIds, ownedFeedIds)
        return top.mapNotNull { cluster ->
            members.findByClusterId(cluster.id).take(CLUSTER_ARTICLES)
                .mapNotNull { byId[it.articleId] }
                .ifEmpty { null }
        }
    }

    private fun starredThisWeek(userId: UUID, windowStart: Instant, ownedFeedIds: Set<UUID>): List<ArticleEntity> {
        val starredIds = states.findByUserIdAndStarredTrue(userId).map { it.articleId }
        return articlesById(starredIds, ownedFeedIds).values
            .filter { !it.publishedAt.isBefore(windowStart) }
            .sortedByDescending { it.publishedAt }
            .take(STARRED_MAX)
    }

    private fun articlesById(ids: List<String>, ownedFeedIds: Set<UUID>): Map<String, ArticleEntity> {
        if (ids.isEmpty()) return emptyMap()
        return articles.findAllById(ids.distinct()).filter { it.feedId in ownedFeedIds }.associateBy { it.id }
    }

    private fun section(
        id: String,
        title: String,
        articlesList: List<ArticleEntity>,
        excerpts: Map<String, String>,
        groupCount: Int = articlesList.size,
    ): EditionSectionJson? {
        if (articlesList.isEmpty()) return null
        return EditionSectionJson(
            id = id,
            topic = null,
            title = title,
            summary = summaryFor(id, articlesList.size, groupCount),
            articleIds = articlesList.map { it.id },
            excerpts = articlesList.mapNotNull { article ->
                val text = plainExcerpt(excerpts[article.id], EDITION_EXCERPT_CHARS)
                text.takeIf { it.isNotBlank() }?.let { EditionExcerptJson(article.id, article.title, it) }
            }.take(EDITION_SECTION_EXCERPTS),
            scores = EditionSectionScoresJson(worthy = 0.0, interest = 0.0),
        )
    }

    private fun summaryFor(id: String, count: Int, sectionCount: Int = count): String {
        fun label(one: String, many: String): String = if (count == 1) one else many
        return when (id) {
            "weekend-clusters" ->
                if (sectionCount == 1) "1 story grew biggest this week." else "$sectionCount stories, $count articles."

            "weekend-starred" -> label("1 starred story from this week.", "$count starred stories from this week.")

            "weekend-longform" -> label("1 long read still waiting.", "$count long reads still waiting.")

            else -> label("1 suggested deep read.", "$count suggested deep reads.")
        }
    }
}
