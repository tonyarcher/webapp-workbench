package timesupapi.storage
import jakarta.annotation.PreDestroy
import org.springframework.data.domain.PageRequest
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import timesupapi.articles.ArticleRepo
import timesupapi.jobs.runJob
import timesupapi.platform.log.log
import java.security.MessageDigest

private const val BATCH_SIZE = 200

/**
 * Moves full excerpts to the object store, gzip, leaving a bounded head in
 * Postgres.
 *
 * The head is what `rss_search_text`, list previews, and cited-id lookups read, so
 * they never touch the store. Set `TIMES_UP_EXCERPT_HEAD_CHARS` to 0 to keep the
 * text only in the store, at the cost of search over excerpt text.
 */
@Component
class ExcerptOffloadService(
    private val articles: ArticleRepo,
    private val objectClient: BodyObjectClient,
    private val config: BodyObjectStoreConfig,
    private val recorder: timesupapi.jobs.JobRunRecorder? = null,
) {
    @Volatile private var stopped = false

    @PreDestroy
    fun stop() {
        stopped = true
    }

    @Scheduled(fixedDelayString = "\${TIMES_UP_EXCERPT_OFFLOAD_MS:60000}")
    @Transactional
    fun runBatch(): Int {
        var moved = 0
        recorder.runJob("excerpt-offload") { moved = runBatchInternal() }
        return moved
    }

    /** Admin run-now entry: same bounded batch, bypassing the pause flag. */
    @Transactional
    fun runBatchNow(): Int = runBatchInternal()

    private fun runBatchInternal(): Int {
        if (stopped || !config.enabled() || !config.excerptOffloadEnabled) return 0
        val rows = articles.excerptOffloadCandidates(
            config.excerptCutoff(java.time.Instant.now()),
            PageRequest.of(0, BATCH_SIZE),
        )
        if (rows.isEmpty()) return 0
        val moved = rows.count { offloadOne(it) }
        if (moved > 0) log("times-up-api", "info", "excerpt offload batch", mapOf("moved" to moved))
        return moved
    }

    private fun offloadOne(row: ArticleRepo.ExcerptRow): Boolean {
        val text = row.excerpt.takeIf { it.isNotBlank() } ?: return false
        val bytes = GzipTextCodec.encode(text)
        val key = objectKey(text.toByteArray(Charsets.UTF_8))
        // Same advisory lock the purge/orphan paths take: while this batch
        // transaction holds it, no deleter can remove the object between
        // the put and the pointer commit at batch end.
        articles.lockStorageKey(key)
        if (!runCatching { objectClient.put(key, bytes) }.isSuccess) return false
        return articles.markExcerptOffloaded(row.id, key, bytes.size.toLong(), head(text), text) > 0
    }

    /** Bound what stays in the row; a zero head is allowed on purpose. */
    internal fun head(text: String): String {
        val limit = config.excerptHeadChars
        return if (limit <= 0 || text.length <= limit) {
            if (limit <= 0) "" else text
        } else {
            text.take(limit)
        }
    }

    internal fun objectKey(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        val hex = digest.joinToString("") { "%02x".format(it) }
        val prefix = config.excerptPrefix.trim('/')
        return if (prefix.isBlank()) "$hex.txt.gz" else "$prefix/$hex.txt.gz"
    }
}
