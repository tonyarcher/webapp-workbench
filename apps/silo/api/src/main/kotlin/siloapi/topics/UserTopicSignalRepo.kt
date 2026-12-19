package siloapi.topics

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.util.UUID

interface UserTopicSignalRepo : JpaRepository<UserTopicSignalEntity, TopicSignalId> {
    fun findByUserIdOrderByHandledAtDesc(userId: UUID): List<UserTopicSignalEntity>

    /** Transaction-scoped Postgres advisory lock; works even with zero rows. */
    @Query(
        value = "select pg_advisory_xact_lock(hashtextextended(cast(:userId as text), 0))",
        nativeQuery = true,
    )
    fun lockUserTopicSignals(@Param("userId") userId: UUID)

    fun findByUserIdAndTopicKey(userId: UUID, topicKey: String): UserTopicSignalEntity?

    @Query(
        "select s.topicKey from UserTopicSignalEntity s " +
            "where s.userId = :userId and s.handledAt is not null",
    )
    fun findHandledTopicKeys(userId: UUID): List<String>

    fun deleteByUserIdAndTopicKey(userId: UUID, topicKey: String): Long

    fun countByUserId(userId: UUID): Long

    fun findFirstByUserIdOrderByUpdatedAtAsc(userId: UUID): UserTopicSignalEntity?
}
