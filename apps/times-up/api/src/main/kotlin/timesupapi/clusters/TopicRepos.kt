package timesupapi.clusters

import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import timesupapi.articles.ArticleEntity
import java.time.Instant
import java.util.UUID

interface TopicArticleRepo : JpaRepository<ArticleEntity, String> {
    interface Candidate {
        val id: String
        val title: String
        val normLink: String?
        val canonicalUrl: String?
        val sourceUrl: String?
    }

    @Query(
        """
        select a.id as id, a.title as title, a.normLink as normLink,
               a.canonicalUrl as canonicalUrl, a.sourceUrl as sourceUrl
          from ArticleEntity a
         where a.topicsExtractedAt is null
         order by a.fetchedAt asc
        """,
    )
    fun candidates(page: Pageable): List<Candidate>

    @Modifying
    @Query("update ArticleEntity a set a.topicsExtractedAt = :now where a.id = :id")
    fun markExtracted(@Param("id") id: String, @Param("now") now: Instant): Int
}

interface ArticleTopicRepo : JpaRepository<ArticleTopicEntity, ArticleTopicId> {
    fun deleteByArticleId(articleId: String)
    fun findByArticleId(articleId: String): List<ArticleTopicEntity>

    interface TopicRow {
        val articleId: String
        val topicKey: String
        val publishedAt: Instant
    }

    @Query(
        """
        select t.articleId as articleId, t.topicKey as topicKey, a.publishedAt as publishedAt
          from ArticleTopicEntity t join ArticleEntity a on a.id = t.articleId
         where a.publishedAt >= :since
        """,
    )
    fun recent(@Param("since") since: Instant, page: Pageable): List<TopicRow>
    fun findByArticleIdIn(articleIds: Collection<String>): List<ArticleTopicEntity>

    interface MonthCount {
        val yr: Int
        val mo: Int
        val cnt: Long
    }

    interface TopicStats {
        val cnt: Long
        val sources: Long
        val firstSeen: Instant?
        val lastSeen: Instant?
    }

    @Query(
        """
        select count(distinct t.articleId) as cnt, count(distinct a.feedId) as sources,
               min(a.publishedAt) as firstSeen, max(a.publishedAt) as lastSeen
          from ArticleTopicEntity t join ArticleEntity a on a.id = t.articleId
         where a.feedId in :feedIds and t.topicKey = :topicKey
        """,
    )
    fun topicStats(@Param("feedIds") feedIds: Collection<UUID>, @Param("topicKey") topicKey: String): TopicStats

    @Query(
        """
        select year(a.publishedAt) as yr, month(a.publishedAt) as mo, count(distinct t.articleId) as cnt
          from ArticleTopicEntity t join ArticleEntity a on a.id = t.articleId
         where a.feedId in :feedIds and t.topicKey = :topicKey
         group by year(a.publishedAt), month(a.publishedAt)
         order by year(a.publishedAt), month(a.publishedAt)
        """,
    )
    fun topicMonths(@Param("feedIds") feedIds: Collection<UUID>, @Param("topicKey") topicKey: String): List<MonthCount>

    interface TopicCountFull {
        val topicKey: String
        val cnt: Long
        val sources: Long
        val firstSeen: Instant
        val lastSeen: Instant
    }

    @Query(
        """
        select t.topicKey as topicKey, count(distinct t.articleId) as cnt,
               count(distinct a.feedId) as sources, min(a.publishedAt) as firstSeen, max(a.publishedAt) as lastSeen
          from ArticleTopicEntity t join ArticleEntity a on a.id = t.articleId
         where a.feedId in :feedIds and t.topicKey like 'phrase:%'
         group by t.topicKey having count(distinct t.articleId) >= :minCount order by count(distinct t.articleId) desc
        """,
    )
    fun topicCounts(
        @Param("feedIds") feedIds: Collection<UUID>,
        @Param("minCount") minCount: Long,
        pageable: Pageable,
    ): List<TopicCountFull>

    @Query(
        """
        select a from ArticleEntity a join ArticleTopicEntity t on t.articleId = a.id
         where a.feedId in :feedIds and t.topicKey = :topicKey order by a.publishedAt desc
        """,
    )
    fun articlesByTopic(
        @Param("feedIds") feedIds: Collection<UUID>,
        @Param("topicKey") topicKey: String,
        pageable: Pageable,
    ): List<ArticleEntity>

    interface TopicCount {
        val topicKey: String
        val cnt: Long
    }

    @Query(
        """
        select t.topicKey as topicKey, count(t) as cnt from ArticleTopicEntity t
         where t.articleId in :ids group by t.topicKey order by count(t) desc
        """,
    )
    fun countByArticleIdIn(@Param("ids") ids: Collection<String>, page: Pageable): List<TopicCount>
}

interface TopicClusterRepo : JpaRepository<TopicClusterEntity, String>

interface TopicClusterAliasRepo : JpaRepository<TopicClusterAliasEntity, String> {
    fun deleteByClusterId(clusterId: String)
    fun findByClusterId(clusterId: String): List<TopicClusterAliasEntity>
}

interface TopicClusterMemberRepo : JpaRepository<TopicClusterMemberEntity, ClusterMemberId> {
    fun deleteByClusterId(clusterId: String)
    fun findByArticleId(articleId: String): List<TopicClusterMemberEntity>
    fun findByArticleIdIn(articleIds: Collection<String>): List<TopicClusterMemberEntity>
    fun findByClusterId(clusterId: String): List<TopicClusterMemberEntity>

    interface MemberRow {
        val id: String
        val title: String
        val feedId: UUID
        val publishedAt: Instant
    }

    @Query(
        """
        select a.id as id, a.title as title, a.feedId as feedId, a.publishedAt as publishedAt
          from TopicClusterMemberEntity m join ArticleEntity a on a.id = m.articleId
         where m.clusterId = :clusterId and a.feedId in :feedIds
         order by a.publishedAt desc
        """,
    )
    fun findMemberRows(
        @Param("clusterId") clusterId: String,
        @Param("feedIds") feedIds: Collection<UUID>,
        page: Pageable,
    ): List<MemberRow>

    interface StorylineRow {
        val id: String
        val title: String
        val feedId: UUID
        val link: String?
        val summary: String?
        val excerpt: String?
        val normLink: String?
        val hot: Float
        val publishedAt: Instant
    }

    @Query(
        """
        select a.id as id, a.title as title, a.feedId as feedId, a.link as link,
               a.summary as summary, a.excerpt as excerpt, a.normLink as normLink, a.hot as hot, a.publishedAt as publishedAt
          from TopicClusterMemberEntity m join ArticleEntity a on a.id = m.articleId
         where m.clusterId = :clusterId and a.feedId in :feedIds
         order by a.publishedAt asc
        """,
    )
    fun findStorylineRows(
        @Param("clusterId") clusterId: String,
        @Param("feedIds") feedIds: Collection<UUID>,
        page: Pageable,
    ): List<StorylineRow>

    @Query(
        """
        select m from TopicClusterMemberEntity m join TopicClusterEntity c on c.id = m.clusterId
         where m.articleId = :articleId order by c.updatedAt desc
        """,
    )
    fun findCurrentByArticleId(@Param("articleId") articleId: String): List<TopicClusterMemberEntity>
}
