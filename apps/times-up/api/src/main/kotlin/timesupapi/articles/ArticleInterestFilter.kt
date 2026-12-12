package timesupapi.articles

import jakarta.persistence.criteria.CriteriaBuilder
import jakarta.persistence.criteria.CriteriaQuery
import jakarta.persistence.criteria.Predicate
import jakarta.persistence.criteria.Root
import timesupapi.interests.InterestEntity
import java.util.UUID

/**
 * R14 interest: operator. EXISTS over the caller's enabled interests
 * joined to the article's topic rows on the interest key, matched by
 * key or label substring — the same key semantics InterestMatcher uses
 * for the promotion lane.
 */
internal fun interestPredicates(
    ops: SearchOperators,
    userId: UUID,
    root: Root<ArticleEntity>,
    query: CriteriaQuery<*>,
    cb: CriteriaBuilder,
): List<Predicate> = ops.interests.map { term ->
    val sub = query.subquery(Long::class.java)
    val interest = sub.from(InterestEntity::class.java)
    val topic = sub.from(timesupapi.clusters.ArticleTopicEntity::class.java)
    sub.select(cb.literal(1L))
    sub.where(
        cb.equal(interest.get<UUID>("userId"), userId),
        cb.equal(interest.get<Boolean>("enabled"), true),
        cb.equal(topic.get<String>("articleId"), root.get<String>("id")),
        cb.equal(topic.get<String>("topicKey"), interest.get<String>("key")),
        cb.or(
            cb.like(cb.lower(interest.get("key")), likeContains(term), '\\'),
            cb.like(cb.lower(interest.get("label")), likeContains(term), '\\'),
        ),
    )
    cb.exists(sub)
}
