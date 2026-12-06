package timesupapi.entities
import org.springframework.data.domain.PageRequest
import timesupapi.articles.ArticleEntity
import timesupapi.clusters.ArticleTopicRepo
import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import java.time.Instant
import java.util.UUID

private const val RELATED_LIMIT = 10
private const val QUESTION_LIMIT = 3

internal fun parseEntityKey(key: String): Pair<String, String>? {
    val kind = key.substringBefore(':', "")
    val name = key.substringAfter(':', "")
    if (name.isBlank() || (kind != "author" && kind != "topic")) return null
    return kind to name
}

internal data class EntityStats(val cnt: Long, val sources: Long, val firstSeen: Instant, val lastSeen: Instant)

internal fun statsFor(
    kind: String,
    name: String,
    feedIds: List<UUID>,
    articles: EntityArticleRepo,
    topics: ArticleTopicRepo,
): EntityStats? {
    val cnt: Long
    val sources: Long
    val first: Instant?
    val last: Instant?
    if (kind == "author") {
        val row = articles.authorStats(feedIds, name)
        cnt = row.cnt
        sources = row.sources
        first = row.firstSeen
        last = row.lastSeen
    } else {
        val row = topics.topicStats(feedIds, "phrase:$name")
        cnt = row.cnt
        sources = row.sources
        first = row.firstSeen
        last = row.lastSeen
    }
    if (cnt == 0L || first == null || last == null) return null
    return EntityStats(cnt, sources, first, last)
}

internal fun monthsFor(
    kind: String,
    name: String,
    feedIds: List<UUID>,
    articles: EntityArticleRepo,
    topics: ArticleTopicRepo,
): List<DossierMonthJson> {
    val rows = if (kind == "author") {
        articles.authorMonths(feedIds, name).map { Triple(it.yr, it.mo, it.cnt) }
    } else {
        topics.topicMonths(feedIds, "phrase:$name").map { Triple(it.yr, it.mo, it.cnt) }
    }
    return rows.map { (yr, mo, cnt) -> DossierMonthJson("%04d-%02d".format(yr, mo), cnt.toInt()) }
}

internal fun ArticleEntity.toDossierArticle(titles: Map<UUID, String>) = DossierArticleJson(
    articleId = id,
    title = title,
    link = link,
    feedTitle = titles[feedId],
    publishedAt = publishedAt.toEpochMilli(),
)

internal fun EntityArticleRepo.AuthorCount.authorKey(): String = "author:$author"

internal fun ArticleTopicRepo.TopicCountFull.topicEntityKey(): String = "topic:" + topicLabel()

internal fun ArticleTopicRepo.TopicCountFull.topicLabel(): String = topicKey.removePrefix("phrase:")

internal fun relatedEntities(
    found: List<ArticleEntity>,
    kind: String,
    name: String,
    feedIds: List<UUID>,
    topics: ArticleTopicRepo,
    articles: EntityArticleRepo,
): List<RelatedEntityJson> {
    val ids = found.map { it.id }
    val topicRows = topics.countByArticleIdIn(ids, PageRequest.of(0, RELATED_LIMIT + 1))
    val relatedTopics = topicRows.filter { it.topicKey != "phrase:$name" || kind != "topic" }
        .take(RELATED_LIMIT)
        .map { row ->
            val label = row.topicKey.removePrefix("phrase:")
            RelatedEntityJson("topic:$label", "topic", label, row.cnt)
        }
    val relatedAuthors = relatedAuthors(ids, kind, name, feedIds, topics, articles)
    return (relatedTopics + relatedAuthors).sortedByDescending { it.count }.take(RELATED_LIMIT)
}

private fun relatedAuthors(
    ids: List<String>,
    kind: String,
    name: String,
    feedIds: List<UUID>,
    topics: ArticleTopicRepo,
    articles: EntityArticleRepo,
): List<RelatedEntityJson> {
    val keys = topics.findByArticleIdIn(ids).map { it.topicKey }.distinct()
    if (keys.isEmpty()) return emptyList()
    return articles.authorCountsByTopicKeys(feedIds, keys, PageRequest.of(0, RELATED_LIMIT + 1))
        .filter { kind != "author" || it.author != name }
        .take(RELATED_LIMIT)
        .map { RelatedEntityJson(it.authorKey(), "author", it.author, it.cnt) }
}

internal fun openQuestionsFor(
    found: List<ArticleEntity>,
    members: TopicClusterMemberRepo,
    clusters: TopicClusterRepo,
): List<String> {
    val clusterIds = members.findByArticleIdIn(found.map { it.id }).map { it.clusterId }.distinct()
    if (clusterIds.isEmpty()) return emptyList()
    return clusters.findAllById(clusterIds)
        .filter { it.growthRate >= GROWING_RATE }
        .sortedByDescending { it.growthRate }
        .take(QUESTION_LIMIT)
        .map { "What happens next with ${it.label}?" }
}

private const val GROWING_RATE = 0.25
