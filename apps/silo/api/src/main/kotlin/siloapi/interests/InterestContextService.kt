package siloapi.interests

import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Clock
import java.time.Instant
import java.util.UUID

@Service
class InterestContextService(
    private val nodes: InterestNodeRepo,
    private val signals: InterestSignalRepo,
    private val mutes: InterestMuteRepo,
    private val refs: SourceRefRepo,
    private val contexts: InterestContextRepo,
    private val mapper: ObjectMapper = ObjectMapper().findAndRegisterModules(),
) {
    internal var clock: Clock = Clock.systemUTC()

    @Transactional(readOnly = true)
    fun contextFor(userId: UUID): InterestContext {
        val builtAt = contexts.findById(userId).orElse(null)?.builtAt
        val interests = nodes.findByUserIdOrderByWeightDesc(userId).map { it.toNode() }
        val muted = mutes.findByUserId(userId).map { it.mutedKey }.sorted()
        val softRefs = refs.findByUserIdOrderByPublishedAtDesc(userId).map { it.toRef() }
        return InterestContext(userId, builtAt, interests, muted, softRefs)
    }

    @Transactional
    fun replace(userId: UUID, input: InterestContextInput): InterestContext {
        validateContext(userId, input)
        validateSnapshotSize(mapper.writeValueAsBytes(input).size)
        val now = Instant.now(clock)
        clearExisting(userId)
        persistSnapshot(userId, input, now)
        return contextFor(userId)
    }

    @Transactional(readOnly = true)
    fun exportFor(userId: UUID): InterestContext = contextFor(userId)

    @Transactional
    fun delete(userId: UUID) {
        clearExisting(userId)
        signals.deleteByUserId(userId)
        contexts.deleteById(userId)
    }

    private fun clearExisting(userId: UUID) {
        nodes.deleteByUserId(userId)
        mutes.deleteByUserId(userId)
        refs.deleteByUserId(userId)
        nodes.flush()
        mutes.flush()
        refs.flush()
    }

    private fun persistSnapshot(userId: UUID, input: InterestContextInput, now: Instant) {
        nodes.saveAll(input.interests.map { it.toEntity(userId, now) })
        upsertSignals(userId, input.interests, now)
        mutes.saveAll(
            input.mutedKeys.distinct().map {
                InterestMuteEntity(userId = userId, mutedKey = it, createdAt = now)
            },
        )
        refs.saveAll(input.sourceRefs.map { it.toEntity(userId, now) })
        contexts.save(InterestContextEntity(userId = userId, builtAt = input.builtAt ?: now, updatedAt = now))
    }

    private fun upsertSignals(userId: UUID, interests: List<InterestInput>, now: Instant) {
        val existing = signals.findByUserId(userId).associateBy { it.kind to it.key }
        val wanted = interests.map { it.kind to it.key }.toSet()
        val stale = existing.values.filter { (it.kind to it.key) !in wanted }
        if (stale.isNotEmpty()) signals.deleteAll(stale)
        signals.saveAll(
            interests.map { interest ->
                val prior = existing[interest.kind to interest.key]
                InterestSignalEntity(
                    userId = userId,
                    kind = interest.kind,
                    key = interest.key,
                    actionCount = (prior?.actionCount ?: 0) + 1,
                    lastAction = "snapshot",
                    updatedAt = now,
                )
            },
        )
    }
}

private fun InterestNodeEntity.toNode(): InterestNode = InterestNode(kind, key, label, weight, origin, enabled)

private fun InterestInput.toEntity(userId: UUID, now: Instant): InterestNodeEntity = InterestNodeEntity(
    userId = userId,
    kind = kind,
    key = key,
    label = label,
    weight = weight,
    origin = origin,
    enabled = enabled,
    createdAt = now,
    updatedAt = now,
)

private fun SourceRefEntity.toRef(): SourceRef =
    SourceRef(sourceKind, sourceId, url, title, publishedAt, score, reason, interestKey)

private fun SourceRefInput.toEntity(userId: UUID, now: Instant): SourceRefEntity = SourceRefEntity(
    userId = userId,
    interestKind = null,
    interestKey = interestKey,
    sourceKind = sourceKind,
    sourceId = sourceId,
    url = url,
    title = title,
    publishedAt = publishedAt,
    score = score,
    reason = reason,
    createdAt = now,
)
