package timesupapi.silo

import com.fasterxml.jackson.databind.ObjectMapper
import timesupapi.interests.InterestEntity
import timesupapi.interests.InterestRepo
import timesupapi.interests.LaneRow
import timesupapi.interests.MuteRuleEntity
import timesupapi.interests.MuteService
import timesupapi.interests.PromotionLaneService
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.time.Instant
import java.util.UUID

private const val PUBLISH_TIMEOUT_MS = 10_000L
private const val MAX_INTERESTS = 500
private const val MAX_SOURCE_REFS = 100
private const val MAX_MUTED_KEYS = 500
private const val MAX_TERMS_PER_RULE = 50
private const val SERVICE_NAME = "times-up-api"
private const val SOURCE_KIND_TIMESUP_ARTICLE = "timesup_article"

/** Bounded, metadata-only interest snapshot sent to Silo. */
data class InterestContextSnapshot(
    val userId: UUID,
    val builtAt: Instant,
    val interests: List<InterestSnapshotItem>,
    val mutedKeys: List<String>,
    val sourceRefs: List<SourceRefSnapshotItem>,
)

data class InterestSnapshotItem(
    val kind: String,
    val key: String,
    val label: String,
    val weight: Double,
    val origin: String,
    val enabled: Boolean,
)

data class SourceRefSnapshotItem(
    val sourceKind: String,
    val sourceId: String,
    val url: String? = null,
    val title: String = "",
    val publishedAt: Instant? = null,
    val score: Double? = null,
    val reason: String? = null,
    val interestKey: String? = null,
)

/** Last publish attempt outcome per user (Q7 panel read-back). */
data class PublishStatus(val atEpochMs: Long, val ok: Boolean, val error: String? = null)

/**
 * Best-effort publisher from Times Up's authoritative interest graph to
 * Silo. Only enabled interest metadata, muted keys, and soft Times Up
 * article references cross the boundary; no article body, summary, or
 * excerpt is included.
 */

interface SiloInterestPublisher {
    fun publish(userId: UUID)

    /** Most recent publish attempt, or null if none since boot. */
    fun lastPublish(userId: UUID): PublishStatus? = null
}

class HttpSiloInterestPublisher(
    private val lane: PromotionLaneService,
    private val mutes: MuteService,
    private val interests: InterestRepo,
    private val baseUrl: String?,
    private val token: String?,
    private val client: HttpClient = HttpClient.newBuilder()
        .connectTimeout(Duration.ofMillis(PUBLISH_TIMEOUT_MS))
        .build(),
    private val mapper: ObjectMapper = ObjectMapper(),
) : SiloInterestPublisher {
    private val publishStatus = java.util.concurrent.ConcurrentHashMap<UUID, PublishStatus>()

    override fun lastPublish(userId: UUID): PublishStatus? = publishStatus[userId]

    override fun publish(userId: UUID) {
        val base = baseUrl?.trim()?.trimEnd('/')?.takeIf { it.isNotEmpty() }
        if (base == null) {
            publishStatus[userId] = PublishStatus(System.currentTimeMillis(), false, "silo not configured")
            return
        }
        try {
            sendSnapshot(buildSnapshot(userId), base)
        } catch (@Suppress("TooGenericExceptionCaught") err: Exception) {
            // Any failure in the configured publish path is recorded, not just send failures.
            val detail = err.message?.takeIf { it.startsWith("silo interest publish HTTP") }
                ?: err.javaClass.simpleName
            publishStatus[userId] = PublishStatus(System.currentTimeMillis(), false, detail)
            throw err
        }
        publishStatus[userId] = PublishStatus(System.currentTimeMillis(), true)
    }

    private fun buildSnapshot(userId: UUID): InterestContextSnapshot = interestSnapshot(
        userId = userId,
        interests = interests.findByUserIdAndEnabled(userId, true),
        rows = lane.build(userId).rows,
        muteRules = mutes.list(userId),
        builtAt = Instant.now(),
    )

    private fun sendSnapshot(snapshot: InterestContextSnapshot, base: String) {
        val payload = mapper.writeValueAsString(interestContextPayload(snapshot))
        val builder = HttpRequest.newBuilder(URI.create("$base/internal/users/${snapshot.userId}/interest-context"))
            .timeout(Duration.ofMillis(PUBLISH_TIMEOUT_MS))
            .header("Content-Type", "application/json")
            .header("X-Api-Version", "1")
            .PUT(HttpRequest.BodyPublishers.ofString(payload))
        if (!token.isNullOrBlank()) builder.header("X-Silo-Token", token)
        val response = client.send(builder.build(), HttpResponse.BodyHandlers.discarding())
        if (response.statusCode() !in 200..299) {
            throw IllegalStateException("silo interest publish HTTP " + response.statusCode())
        }
    }
}

internal fun interestSnapshot(
    userId: UUID,
    interests: List<InterestEntity>,
    rows: List<LaneRow>,
    muteRules: List<MuteRuleEntity>,
    builtAt: Instant,
): InterestContextSnapshot = InterestContextSnapshot(
    userId = userId,
    builtAt = builtAt,
    interests = snapshotInterests(interests),
    mutedKeys = snapshotMutedKeys(muteRules),
    sourceRefs = snapshotSourceRefs(rows),
)

private fun snapshotInterests(interests: List<InterestEntity>): List<InterestSnapshotItem> = interests
    .filter { it.enabled && it.kind.isNotBlank() && it.key.isNotBlank() }
    .distinctBy { it.kind to it.key }
    .sortedWith(compareByDescending<InterestEntity> { it.weight }.thenBy { it.key })
    .take(MAX_INTERESTS)
    .map {
        InterestSnapshotItem(
            kind = it.kind,
            key = it.key,
            label = it.label,
            weight = it.weight,
            origin = it.origin,
            enabled = it.enabled,
        )
    }

private fun snapshotMutedKeys(muteRules: List<MuteRuleEntity>): List<String> = muteRules
    .filter { it.enabled }
    .flatMap { rule -> rule.terms.split(',').map { it.trim().lowercase() } }
    .filter { it.isNotEmpty() }
    .distinct()
    .sorted()
    .take(MAX_MUTED_KEYS)

private fun snapshotSourceRefs(rows: List<LaneRow>): List<SourceRefSnapshotItem> = rows
    .filter { it.articleId.isNotBlank() }
    .distinctBy { it.articleId }
    .take(MAX_SOURCE_REFS)
    .map { row ->
        SourceRefSnapshotItem(
            sourceKind = SOURCE_KIND_TIMESUP_ARTICLE,
            sourceId = row.articleId,
            title = row.title,
            score = row.score,
            reason = row.reason,
            interestKey = row.interestKey,
        )
    }

internal fun interestContextPayload(snapshot: InterestContextSnapshot): Map<String, Any?> = linkedMapOf(
    "userId" to snapshot.userId.toString(),
    "builtAt" to snapshot.builtAt.toString(),
    "interests" to snapshot.interests.map { interestPayload(it) },
    "mutedKeys" to snapshot.mutedKeys,
    "sourceRefs" to snapshot.sourceRefs.map { sourceRefPayload(it) },
)

private fun interestPayload(interest: InterestSnapshotItem): Map<String, Any?> = linkedMapOf(
    "kind" to interest.kind,
    "key" to interest.key,
    "label" to interest.label,
    "weight" to interest.weight,
    "origin" to interest.origin,
    "enabled" to interest.enabled,
)

private fun sourceRefPayload(ref: SourceRefSnapshotItem): Map<String, Any?> = linkedMapOf(
    "sourceKind" to ref.sourceKind,
    "sourceId" to ref.sourceId,
    "url" to ref.url,
    "title" to ref.title,
    "publishedAt" to ref.publishedAt?.toString(),
    "score" to ref.score,
    "reason" to ref.reason,
    "interestKey" to ref.interestKey,
)

/**
 * Log-and-swallow publisher wrapper. Publication runs on a bounded daemon
 * executor so Silo latency or outage cannot block the user mutation or
 * the single-thread import worker; failures are logged from that thread.
 */
private const val PUBLISH_QUEUE_CAPACITY = 64

private val publishExecutor = java.util.concurrent.ThreadPoolExecutor(
    1,
    1,
    0L,
    java.util.concurrent.TimeUnit.MILLISECONDS,
    java.util.concurrent.ArrayBlockingQueue(PUBLISH_QUEUE_CAPACITY),
    { runnable -> Thread(runnable, "silo-interest-publish").apply { isDaemon = true } },
    java.util.concurrent.ThreadPoolExecutor.CallerRunsPolicy(),
)

internal fun publishInterestQuietly(publisher: SiloInterestPublisher, userId: UUID) {
    try {
        publishExecutor.execute {
            try {
                publisher.publish(userId)
            } catch (@Suppress("TooGenericExceptionCaught") err: Exception) {
                logPublishFailure(userId, err)
            }
        }
    } catch (@Suppress("TooGenericExceptionCaught") err: Exception) {
        logPublishFailure(userId, err)
    }
}

private fun logPublishFailure(userId: UUID, err: Exception) {
    timesupapi.platform.log.log(
        SERVICE_NAME,
        "warn",
        "silo interest publish failed",
        mapOf("user_id" to userId.toString(), "err" to (err.message ?: "error")),
    )
}
