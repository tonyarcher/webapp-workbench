package timesupapi.feeds

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.util.UUID

interface FeedRepo : JpaRepository<FeedEntity, UUID> {
    fun findByXmlUrl(xmlUrl: String): FeedEntity?

    fun findByXmlUrlIn(xmlUrls: Collection<String>): List<FeedEntity>

    interface FeedArticleCount {
        val feedId: UUID
        val articleCount: Long
    }

    /** Article counts per feed for the given ids (admin ops storage share). */
    @Query(
        value = """
        select feed_id as feedId, count(*) as articleCount
          from articles
         where feed_id in :ids
         group by feed_id
        """,
        nativeQuery = true,
    )
    fun articleCounts(@Param("ids") ids: Collection<UUID>): List<FeedArticleCount>
}
