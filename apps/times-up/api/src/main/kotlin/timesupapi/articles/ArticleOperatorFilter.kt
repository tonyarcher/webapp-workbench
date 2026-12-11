package timesupapi.articles
import jakarta.persistence.criteria.CriteriaBuilder
import jakarta.persistence.criteria.CriteriaQuery
import jakarta.persistence.criteria.Predicate
import jakarta.persistence.criteria.Root
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FolderEntity
import timesupapi.feeds.FolderFeedEntity
import timesupapi.feeds.SubscriptionEntity
import java.time.Instant
import java.util.UUID

internal fun operatorPredicates(
    ops: SearchOperators?,
    userId: UUID,
    root: Root<ArticleEntity>,
    query: CriteriaQuery<*>,
    cb: CriteriaBuilder,
): List<Predicate> {
    if (ops == null) return emptyList()
    return buildList {
        addAll(datePredicates(ops, root, cb))
        addAll(authorPredicates(ops, root, cb))
        addAll(feedPredicates(ops, userId, root, query, cb))
        addAll(folderPredicates(ops, userId, root, query, cb))
        addAll(flagPredicates(ops, userId, root, query, cb))
        addAll(topicPredicates(ops, root, query, cb))
        addAll(interestPredicates(ops, userId, root, query, cb))
        addAll(lengthPredicates(ops, root, cb))
    }
}

private fun datePredicates(ops: SearchOperators, root: Root<ArticleEntity>, cb: CriteriaBuilder): List<Predicate> =
    listOfNotNull(
        ops.afterMs?.let { cb.greaterThanOrEqualTo(root.get("publishedAt"), Instant.ofEpochMilli(it)) },
        ops.beforeMs?.let { cb.lessThanOrEqualTo(root.get("publishedAt"), Instant.ofEpochMilli(it)) },
    )

private fun authorPredicates(ops: SearchOperators, root: Root<ArticleEntity>, cb: CriteriaBuilder): List<Predicate> =
    ops.authors.map { term ->
        cb.like(cb.lower(cb.coalesce(root.get("author"), "")), likeContains(term), '\\')
    }

private fun feedPredicates(
    ops: SearchOperators,
    userId: UUID,
    root: Root<ArticleEntity>,
    query: CriteriaQuery<*>,
    cb: CriteriaBuilder,
): List<Predicate> = ops.feeds.map { term ->
    val sub = query.subquery(Long::class.java)
    val feed = sub.from(FeedEntity::class.java)
    val subr = sub.from(SubscriptionEntity::class.java)
    sub.select(cb.literal(1L))
    sub.where(
        cb.equal(feed.get<UUID>("id"), root.get<UUID>("feedId")),
        cb.equal(subr.get<UUID>("feedId"), root.get<UUID>("feedId")),
        cb.equal(subr.get<UUID>("userId"), userId),
        cb.like(cb.lower(cb.coalesce(feed.get("title"), "")), likeContains(term), '\\'),
    )
    cb.exists(sub)
}

private fun folderPredicates(
    ops: SearchOperators,
    userId: UUID,
    root: Root<ArticleEntity>,
    query: CriteriaQuery<*>,
    cb: CriteriaBuilder,
): List<Predicate> = ops.folders.map { term ->
    val sub = query.subquery(Long::class.java)
    val ff = sub.from(FolderFeedEntity::class.java)
    val folder = sub.from(FolderEntity::class.java)
    val subr = sub.from(SubscriptionEntity::class.java)
    sub.select(cb.literal(1L))
    sub.where(
        cb.equal(ff.get<UUID>("feedId"), root.get<UUID>("feedId")),
        cb.equal(ff.get<UUID>("folderId"), folder.get<UUID>("id")),
        cb.equal(folder.get<UUID>("userId"), userId),
        cb.equal(subr.get<UUID>("feedId"), root.get<UUID>("feedId")),
        cb.equal(subr.get<UUID>("userId"), userId),
        cb.like(cb.lower(cb.coalesce(folder.get("title"), "")), likeContains(term), '\\'),
    )
    cb.exists(sub)
}

private fun flagPredicates(
    ops: SearchOperators,
    userId: UUID,
    root: Root<ArticleEntity>,
    query: CriteriaQuery<*>,
    cb: CriteriaBuilder,
): List<Predicate> = buildList {
    if (ops.isStarred == true) add(starredPredicate(userId, root, query, cb, true))
    if (ops.isUnread == true) add(unreadPredicate(userId, root, query, cb))
    if (ops.isRead == true) add(starredPredicate(userId, root, query, cb, null, read = true))
    if (ops.hasImage == true) add(cb.isNotNull(root.get<String>("image")))
    if (ops.isPopular == true) add(cb.greaterThanOrEqualTo(root.get<Float>("popularity"), POPULAR_MIN))
    // hasVideo/minReadMinutes not enforceable server-side (no columns); client refines.
}

private fun starredPredicate(
    userId: UUID,
    root: Root<ArticleEntity>,
    query: CriteriaQuery<*>,
    cb: CriteriaBuilder,
    starred: Boolean? = null,
    read: Boolean? = null,
): Predicate {
    val sub = query.subquery(Long::class.java)
    val state = sub.from(ArticleStateEntity::class.java)
    sub.select(cb.literal(1L))
    val conds = mutableListOf(
        cb.equal(state.get<UUID>("userId"), userId),
        cb.equal(state.get<String>("articleId"), root.get<String>("id")),
    )
    if (starred != null) conds.add(cb.equal(state.get<Boolean>("starred"), starred))
    if (read != null) conds.add(cb.equal(state.get<Boolean>("read"), read))
    sub.where(*conds.toTypedArray())
    return cb.exists(sub)
}

private const val POPULAR_MIN = 4f
private const val LENGTH_MEDIUM_MIN = 1200
private const val LENGTH_LONG_MIN = 6000

private fun topicPredicates(
    ops: SearchOperators,
    root: Root<ArticleEntity>,
    query: CriteriaQuery<*>,
    cb: CriteriaBuilder,
): List<Predicate> = ops.topics.map { term ->
    val sub = query.subquery(Long::class.java)
    val topic = sub.from(timesupapi.clusters.ArticleTopicEntity::class.java)
    sub.select(cb.literal(1L))
    sub.where(
        cb.equal(topic.get<String>("articleId"), root.get<String>("id")),
        cb.like(cb.lower(topic.get("topicKey")), likeContains(term), '\\'),
    )
    cb.exists(sub)
}

private fun lengthPredicates(ops: SearchOperators, root: Root<ArticleEntity>, cb: CriteriaBuilder): List<Predicate> {
    val bucket = ops.lengthBucket ?: return emptyList()
    val len = cb.coalesce(cb.length(root.get<String>("excerpt")), 0)
    return listOf(
        when (bucket) {
            "short" -> cb.lessThan(len, LENGTH_MEDIUM_MIN)
            "long" -> cb.greaterThanOrEqualTo(len, LENGTH_LONG_MIN)
            else -> cb.and(cb.greaterThanOrEqualTo(len, LENGTH_MEDIUM_MIN), cb.lessThan(len, LENGTH_LONG_MIN))
        },
    )
}

internal fun likeContains(term: String): String =
    """%${term.lowercase().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")}%"""
