package timesupapi.articles

import org.springframework.cache.annotation.Cacheable
import org.springframework.stereotype.Service
import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import timesupapi.feeds.AffinityRepo
import timesupapi.feeds.FolderEntity
import timesupapi.feeds.FolderRepo
import java.util.UUID

/** One folder after the reduce step: counts now, article JSON attached later. */
private data class ReducedSection(val folder: FolderEntity, val matched: Int, val articleIds: List<String>)

/**
 * The reduce half of the home aggregate. [HomeQuery] maps every folder to a
 * bounded candidate window in one statement; this service applies the same
 * Interesting model the browser used to run after fetching each folder, then
 * hydrates only the rows a section actually shows.
 */
@Service
class HomeService(
    private val folders: FolderRepo,
    private val homeQuery: HomeQuery,
    private val listQuery: ArticleListQuery,
    private val states: ArticleStateRepo,
    private val scores: ArticleScoreRepo,
    private val affinity: AffinityRepo,
    private val clusterMembers: TopicClusterMemberRepo,
    private val clusters: TopicClusterRepo,
) {
    @Cacheable(cacheNames = ["home"], key = "#userId.toString() + ':' + #body.hashCode()")
    fun build(userId: UUID, body: HomeRequest): HomeJson {
        val options = parseHomeOptions(body)
        val folderRows = folders.findByUserIdOrderBySortOrderAscCreatedAtAsc(userId)
            .filter { it.id !in options.excluded }
        if (folderRows.isEmpty()) return HomeJson(System.currentTimeMillis(), emptyList())
        val byFolder = candidates(userId, options).groupBy { it.folderId }
        val reduced = folderRows.map { reduce(it, byFolder[it.id].orEmpty(), options) }
        val jsonById = hydrate(userId, reduced.flatMap { it.articleIds })
        val sections = reduced.mapNotNull { section ->
            // Today hides an empty folder; Interesting keeps it so the counts
            // refresher can write a zero badge back.
            if (options.mode == HomeMode.TODAY && section.articleIds.isEmpty()) return@mapNotNull null
            HomeSectionJson(
                folderId = section.folder.id.toString(),
                title = section.folder.title,
                matched = section.matched,
                articles = section.articleIds.mapNotNull(jsonById::get),
            )
        }
        return HomeJson(System.currentTimeMillis(), sections)
    }

    private fun candidates(userId: UUID, options: HomeOptions): List<HomeCandidateRow> =
        if (options.mode == HomeMode.TODAY) {
            homeQuery.hotCandidates(userId, options.unreadOnly, options.since, options.candidateLimit)
        } else {
            homeQuery.newestCandidates(userId, options.unreadOnly, options.since, options.candidateLimit)
        }

    private fun reduce(folder: FolderEntity, rows: List<HomeCandidateRow>, options: HomeOptions): ReducedSection =
        if (options.mode ==
            HomeMode.TODAY
        ) {
            todaySection(folder, rows, options)
        } else {
            interestingSection(folder, rows, options)
        }

    private fun todaySection(folder: FolderEntity, rows: List<HomeCandidateRow>, options: HomeOptions): ReducedSection {
        val picked = rows
            .sortedWith(
                compareByDescending<HomeCandidateRow> {
                    if (options.interestingFirst) interestingScore(it.title, options.wordMap) else 0.0
                }.thenByDescending { it.hot }.thenBy { it.articleId },
            )
            .take(options.perFolder)
        return ReducedSection(folder, 0, picked.map { it.articleId })
    }

    private fun interestingSection(
        folder: FolderEntity,
        rows: List<HomeCandidateRow>,
        options: HomeOptions,
    ): ReducedSection {
        // The Interesting view and the badge refresher both fetch the full
        // batch (server-side unread filtering would starve a read-filled recent
        // window); the client filters unread, so the badge counts the unread
        // subset of the same candidates the list ranks.
        val items = rows.map { InterestingItem(it.articleId, it.title) }
        val strictness = folder.id?.let(options::strictnessFor) ?: options.strictness
        val selected = selectInteresting(items, options.wordMap, strictness)
        // The badge is always the unread Interesting count, so read rows still
        // ranked in the full batch never inflate it.
        val readIds = rows.filter { it.wasRead }.mapTo(HashSet()) { it.articleId }
        val matched = selected.count { it.id !in readIds }
        return ReducedSection(folder, matched, selected.take(options.perFolder).map { it.id })
    }

    private fun hydrate(userId: UUID, ids: List<String>): Map<String, ArticleJson> {
        if (ids.isEmpty()) return emptyMap()
        val rows = listQuery.findByIds(ids)
        val ctx = enrichContext(userId, states, scores, affinity, clusterMembers, clusters, rows)
        return rows.associate { it.id to enrichedJson(it, ctx) }
    }
}
