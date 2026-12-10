package timesupapi.entities
import org.springframework.data.domain.PageRequest
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.articles.ArticleEntity
import timesupapi.clusters.ArticleTopicRepo
import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.platform.ApiException
import java.time.Instant
import java.util.UUID

private const val MIN_AUTHOR_MENTIONS = 5L
private const val MIN_TOPIC_MENTIONS = 10L
private const val MENTION_SCAN = 1000
private const val KEY_STORIES = 5
private const val RECENT_LIMIT = 20

/**
 * Entity dossiers (M2): recurring authors and headline topics compiled
 * from the reader's subscribed library only. Mute hides an entity from the
 * index; forget additionally makes its dossier unavailable. No external
 * knowledge is consulted — every fact links back to library rows.
 * Pure assembly helpers live in EntityDossierParts.kt.
 */
@Service
class EntityService(
    private val articles: EntityArticleRepo,
    private val topics: ArticleTopicRepo,
    private val feeds: FeedRepo,
    private val clusters: TopicClusterRepo,
    private val members: TopicClusterMemberRepo,
    private val subscriptions: SubscriptionRepo,
    private val mutes: EntityMuteRepo,
) {
    fun index(userId: UUID, limit: Int): EntitiesIndexJson {
        val feedIds = subscriptions.findFeedIdsByUserId(userId)
        if (feedIds.isEmpty()) return EntitiesIndexJson(emptyList())
        val suppressed = mutes.findByUserId(userId).associateBy { it.entityKey }
        val capped = limit.coerceIn(1, 100)
        val entries = authorEntries(feedIds, capped, suppressed) + topicEntries(feedIds, capped, suppressed)
        return EntitiesIndexJson(entries.sortedByDescending { it.mentionCount }.take(capped))
    }

    fun dossier(userId: UUID, key: String): DossierJson {
        val mute = mutes.findById(EntityMuteId(userId, key)).orElse(null)
        val parsed = if (mute?.forgotten == true) null else parseEntityKey(key)
        val feedIds = subscriptions.findFeedIdsByUserId(userId)
        val found = parsed?.let { (kind, name) -> articlesFor(kind, name, feedIds) } ?: emptyList()
        val stats = parsed?.let { (kind, name) -> statsFor(kind, name, feedIds, articles, topics) }
        if (parsed == null || found.isEmpty() ||
            stats == null
        ) {
            throw ApiException(HttpStatus.NOT_FOUND, "Entity not found")
        }
        val titles = feeds.findAllById(found.map { it.feedId }.distinct()).associate { it.id!! to it.title }
        return dossierJson(
            key, parsed.first, parsed.second, found, titles, feedIds, mute != null, stats,
            monthsFor(
                parsed.first,
                parsed.second,
                feedIds,
                articles,
                topics,
            ),
        )
    }

    fun mute(userId: UUID, key: String): EntityMuteJson = suppress(userId, key, forgotten = false)

    fun forget(userId: UUID, key: String): EntityMuteJson = suppress(userId, key, forgotten = true)

    fun unmute(userId: UUID, key: String): EntityMuteJson {
        mutes.deleteById(EntityMuteId(userId, key))
        return EntityMuteJson(key, muted = false, forgotten = false)
    }

    private fun suppress(userId: UUID, key: String, forgotten: Boolean): EntityMuteJson {
        val existing = mutes.findById(EntityMuteId(userId, key)).orElse(null)
        val row = EntityMuteEntity(
            userId = userId,
            entityKey = key,
            forgotten =
            forgotten || existing?.forgotten == true,
        )
        mutes.save(row)
        return EntityMuteJson(key, muted = true, forgotten = row.forgotten)
    }

    private fun articlesFor(kind: String, name: String, feedIds: List<UUID>): List<ArticleEntity> {
        if (feedIds.isEmpty()) return emptyList()
        val page = PageRequest.of(0, MENTION_SCAN)
        return if (kind == "author") {
            articles.findByFeedIdInAndAuthorOrderByPublishedAtDesc(feedIds, name, page)
        } else {
            topics.articlesByTopic(feedIds, "phrase:$name", page)
        }
    }

    private fun authorEntries(
        feedIds: List<UUID>,
        capped: Int,
        suppressed: Map<String, EntityMuteEntity>,
    ): List<EntityIndexEntryJson> = articles.authorCounts(feedIds, MIN_AUTHOR_MENTIONS, PageRequest.of(0, capped))
        .filter { suppressed[it.authorKey()]?.forgotten != true }
        .map { row ->
            EntityIndexEntryJson(
                key = row.authorKey(),
                kind = "author",
                label = row.author,
                mentionCount = row.cnt,
                sourceCount = row.sources,
                firstSeen = row.firstSeen.toEpochMilli(),
                lastSeen = row.lastSeen.toEpochMilli(),
                muted = suppressed.containsKey(row.authorKey()),
            )
        }

    private fun topicEntries(
        feedIds: List<UUID>,
        capped: Int,
        suppressed: Map<String, EntityMuteEntity>,
    ): List<EntityIndexEntryJson> = topics.topicCounts(feedIds, MIN_TOPIC_MENTIONS, PageRequest.of(0, capped))
        .filter { suppressed[it.topicEntityKey()]?.forgotten != true }
        .map { row ->
            EntityIndexEntryJson(
                key = row.topicEntityKey(),
                kind = "topic",
                label = row.topicLabel(),
                mentionCount = row.cnt,
                sourceCount = row.sources,
                firstSeen = row.firstSeen.toEpochMilli(),
                lastSeen = row.lastSeen.toEpochMilli(),
                muted = suppressed.containsKey(row.topicEntityKey()),
            )
        }

    private fun dossierJson(
        key: String,
        kind: String,
        name: String,
        found: List<ArticleEntity>,
        titles: Map<UUID, String>,
        feedIds: List<UUID>,
        muted: Boolean,
        stats: EntityStats,
        months: List<DossierMonthJson>,
    ): DossierJson = DossierJson(
        key = key,
        kind = kind,
        label = name,
        mentionCount = stats.cnt.toInt(),
        sourceCount = stats.sources.toInt(),
        firstSeen = stats.firstSeen.toEpochMilli(),
        lastSeen = stats.lastSeen.toEpochMilli(),
        muted = muted,
        keyStories = found.sortedByDescending { it.hot }.take(KEY_STORIES).map { it.toDossierArticle(titles) },
        recentMentions = found.take(RECENT_LIMIT).map { it.toDossierArticle(titles) },
        mentionsByMonth = months,
        related = relatedEntities(found, kind, name, feedIds, topics, articles),
        openQuestions = openQuestionsFor(found, members, clusters),
    )
}
