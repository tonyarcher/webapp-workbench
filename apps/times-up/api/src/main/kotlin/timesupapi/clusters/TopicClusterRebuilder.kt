package timesupapi.clusters
import jakarta.annotation.PreDestroy
import org.springframework.data.domain.PageRequest
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import timesupapi.jobs.runJob
import timesupapi.platform.log.log
import java.time.Duration
import java.time.Instant

private const val WINDOW_DAYS = 7L
private const val MAX_ROWS = 20_000

/** Rebuilds persistent topic groups from learned keys only. */
@Component
class TopicClusterRebuilder(
    private val topics: ArticleTopicRepo,
    private val clusters: TopicClusterRepo,
    private val members: TopicClusterMemberRepo,
    private val aliases: TopicClusterAliasRepo,
    private val recorder: timesupapi.jobs.JobRunRecorder? = null,
) {
    @Volatile private var stopped = false

    @PreDestroy
    fun stop() {
        stopped = true
    }

    @Scheduled(fixedDelayString = "\${TOPIC_CLUSTER_MS:900000}")
    @Transactional
    fun rebuild() {
        recorder.runJob("topic-cluster-rebuild") { rebuild(Instant.now()) }
    }

    internal fun rebuild(now: Instant) {
        if (stopped) return
        val since = now.minus(Duration.ofDays(WINDOW_DAYS))
        val rows = topics.recent(since, PageRequest.of(0, MAX_ROWS))
        val articles = rows.groupBy { it.articleId }.map { (id, keys) ->
            ClusterArticle(id, keys.map { it.topicKey }.toSet(), keys.first().publishedAt)
        }
        val desired = TopicClusterer.cluster(articles, now)
        val desiredByMember = desired.flatMap { c -> c.memberIds.map { it to c.id } }.toMap()
        for (cluster in desired) upsert(cluster, now)
        deleteStale(desired, desiredByMember, since, now)
        log("times-up-api", "info", "topic clusters rebuilt", mapOf("clusters" to desired.size.toString()))
    }

    /**
     * Delete a stored cluster when it is superseded by a rebuilt one that
     * shares any member, or when it has aged out of the window. A cluster with
     * no overlap and a recent last-seen is kept: the candidate query is capped,
     * so absence from this rebuild does not mean the topic is gone. When a
     * cluster is superseded, write a merge-history alias so old ids resolve.
     */
    private fun deleteStale(
        desired: List<TopicCluster>,
        desiredByMember: Map<String, String>,
        since: Instant,
        now: Instant,
    ) {
        val keep = desired.map { it.id }.toSet()
        for (old in clusters.findAll()) {
            if (old.id in keep) continue
            val oldMembers = members.findByClusterId(old.id)
            val target = oldMembers.firstNotNullOfOrNull { desiredByMember[it.articleId] }
            val overlaps = target != null
            if (overlaps || old.lastSeen < since) {
                if (target != null) writeAlias(old.id, target, now)
                clusters.delete(old)
            }
        }
    }

    private fun writeAlias(oldId: String, newId: String, now: Instant) {
        if (oldId == newId) return
        // Re-point any aliases that already resolved to oldId.
        val pointing = aliases.findByClusterId(oldId)
        for (alias in pointing) {
            alias.clusterId = newId
            alias.createdAt = now
        }
        if (pointing.isNotEmpty()) aliases.saveAll(pointing)
        // Record the old cluster id as an alias to the new one.
        val row = aliases.findById(oldId).orElse(null) ?: TopicClusterAliasEntity(aliasId = oldId)
        row.clusterId = newId
        row.createdAt = now
        aliases.save(row)
    }

    private fun upsert(cluster: TopicCluster, now: Instant) {
        // A reused id means this cluster is live again, not an alias.
        if (aliases.existsById(cluster.id)) aliases.deleteById(cluster.id)
        val row = clusters.findById(cluster.id).orElse(null) ?: TopicClusterEntity(id = cluster.id)
        row.label = cluster.label
        row.memberCount = cluster.memberIds.size
        row.growthRate = cluster.growthRate
        row.firstSeen = cluster.firstSeen
        row.lastSeen = cluster.lastSeen
        row.updatedAt = now
        clusters.save(row)
        members.deleteByClusterId(cluster.id)
        members.saveAll(cluster.memberIds.map { TopicClusterMemberEntity(cluster.id, it) })
    }
}
