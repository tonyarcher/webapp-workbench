package siloapi.feeds

import jakarta.persistence.LockModeType
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Lock
import org.springframework.data.jpa.repository.Query
import java.time.Instant
import java.util.UUID

interface FeedRepo : JpaRepository<FeedEntity, UUID> {
    fun findByXmlUrl(xmlUrl: String): FeedEntity?

    /**
     * Old feeds with no remaining articles; used after article pruning.
     * PESSIMISTIC_WRITE locks candidate feed rows so a concurrent import
     * cannot insert a child article between candidate selection and delete.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query(
        "select f from FeedEntity f where f.addedAt < :cutoff and not exists " +
            "(select a from ArticleEntity a where a.feedId = f.id)",
    )
    fun findEmptyAddedBefore(cutoff: Instant): List<FeedEntity>
}
