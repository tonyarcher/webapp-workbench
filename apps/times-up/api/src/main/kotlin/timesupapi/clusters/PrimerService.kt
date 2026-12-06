package timesupapi.clusters
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.stereotype.Service
import timesupapi.articles.ArticleListQuery
import java.time.Instant
import java.util.UUID

private const val ESSENTIAL_MAX = 5
private const val ESSENTIAL_HEAD = 3
private const val EXCERPT_CAP = 500

/**
 * On-demand cluster primer (M3): five essential cited rows assembled from
 * the storyline key selection — no generated prose. Cached per cluster and
 * rebuilt only when the cluster version (memberCount + lastSeen) moves.
 */
@Service
class PrimerService(
    private val storyline: StorylineService,
    private val primers: ClusterPrimerRepo,
    private val articles: ArticleListQuery,
) {
    private val mapper = ObjectMapper()

    fun primer(clusterId: String, userId: UUID): PrimerJson {
        val story = storyline.storyline(clusterId, userId)
        val cached = primers.findById(story.cluster.id).orElse(null)
        if (cached != null && isCurrent(cached, story.cluster)) return cachedResponse(cached, story)
        val built = buildPrimer(story)
        primers.save(
            ClusterPrimerEntity(
                clusterId = story.cluster.id,
                memberCount = story.cluster.memberCount,
                lastSeenAt = Instant.ofEpochMilli(story.cluster.lastSeen),
                generatedAt = Instant.ofEpochMilli(built.generatedAt),
                body = mapper.writeValueAsString(built.essential),
            ),
        )
        return built
    }

    private fun cachedResponse(cached: ClusterPrimerEntity, story: StorylineJson): PrimerJson = PrimerJson(
        clusterId = story.cluster.id,
        label = story.cluster.label,
        memberCount = story.cluster.memberCount,
        sourceCount = story.standsNow.sourceCount,
        generatedAt = cached.generatedAt.toEpochMilli(),
        cached = true,
        essential = parseRows(cached.body),
    )

    private fun isCurrent(cached: ClusterPrimerEntity, cluster: TopicClusterJson): Boolean =
        cached.memberCount == cluster.memberCount && cached.lastSeenAt.toEpochMilli() == cluster.lastSeen

    private fun buildPrimer(story: StorylineJson): PrimerJson {
        val picked = pickEssentials(story)
        val excerpts = articles.findExcerpts(picked.map { it.articleId })
        return PrimerJson(
            clusterId = story.cluster.id,
            label = story.cluster.label,
            memberCount = story.cluster.memberCount,
            sourceCount = story.standsNow.sourceCount,
            generatedAt = Instant.now().toEpochMilli(),
            cached = false,
            essential = picked.map { entry ->
                PrimerRowJson(
                    articleId = entry.articleId,
                    title = entry.title,
                    link = entry.link,
                    feedTitle = entry.feedTitle,
                    publishedAt = entry.publishedAt,
                    role = roleOf(entry, story.timeline.lastOrNull()?.articleId),
                    excerpt = excerpts[entry.articleId]?.replace(Regex("\\s+"), " ")?.trim()?.take(EXCERPT_CAP),
                )
            },
        )
    }

    private fun pickEssentials(story: StorylineJson): List<StorylineEntryJson> {
        val timeline = story.timeline
        if (timeline.isEmpty()) return emptyList()
        val chosen = LinkedHashSet<String>()
        timeline.firstOrNull()?.let { chosen.add(it.articleId) }
        timeline.take(ESSENTIAL_HEAD).forEach { chosen.add(it.articleId) }
        timeline.lastOrNull()?.let { chosen.add(it.articleId) }
        story.standsNow.recent.firstOrNull()?.let { chosen.add(it.articleId) }
        val ordered = timeline.filter { it.articleId in chosen }
        if (ordered.size <= ESSENTIAL_MAX) return ordered
        return listOf(ordered.first()) + ordered.drop(1).takeLast(ESSENTIAL_MAX - 1)
    }

    private fun roleOf(entry: StorylineEntryJson, latestId: String?): String = when {
        entry.origin -> "Origin"
        entry.newSource -> "New source"
        entry.articleId == latestId -> "Latest"
        else -> "Key update"
    }

    private fun parseRows(body: String): List<PrimerRowJson> = try {
        mapper.readTree(body).map { node ->
            PrimerRowJson(
                articleId = node.path("articleId").asText(),
                title = node.path("title").asText(),
                link = node.path("link").asText(null),
                feedTitle = node.path("feedTitle").asText(null),
                publishedAt = node.path("publishedAt").asLong(),
                role = node.path("role").asText(),
                excerpt = node.path("excerpt").asText(null),
            )
        }
    } catch (_: Exception) {
        emptyList()
    }
}
