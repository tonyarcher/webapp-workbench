package timesupapi.articles

import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException
import java.time.Instant
import java.util.UUID

private const val MAX_PER_FOLDER = 200
private const val MAX_CANDIDATES = 500
private const val MAX_WORD_MAP = 2000
private const val DEFAULT_PER_FOLDER = 3
private const val DEFAULT_CANDIDATES = 200

enum class HomeMode { TODAY, INTERESTING }

/** Validated aggregate options; every bound is enforced here, not at the call site. */
data class HomeOptions(
    val mode: HomeMode,
    val perFolder: Int,
    val candidateLimit: Int,
    val unreadOnly: Boolean,
    val since: Instant,
    val excluded: Set<UUID>,
    val wordMap: Map<String, Double>,
    val strictness: Double,
    val strictnessByFolder: Map<String, Double>,
    val interestingFirst: Boolean,
) {
    /** Per-folder strictness when supplied, else the request-wide value. */
    fun strictnessFor(folderId: UUID): Double = strictnessByFolder[folderId.toString()] ?: strictness
}

fun parseHomeOptions(body: HomeRequest): HomeOptions = HomeOptions(
    mode = parseMode(body.mode),
    perFolder = bounded(body.perFolder ?: DEFAULT_PER_FOLDER, MAX_PER_FOLDER, "perFolder"),
    candidateLimit = bounded(body.candidateLimit ?: DEFAULT_CANDIDATES, MAX_CANDIDATES, "candidateLimit"),
    unreadOnly = body.unreadOnly ?: true,
    since = body.since?.takeIf { it > 0 }?.let(Instant::ofEpochMilli) ?: Instant.EPOCH,
    excluded = parseExcluded(body.excludedFolderIds),
    wordMap = parseWordMap(body.wordMap),
    strictness = clampInterestingStrictness(body.strictness).toDouble(),
    strictnessByFolder = parseStrictnessByFolder(body.strictnessByFolder),
    interestingFirst = body.interestingFirst ?: false,
)

private fun parseMode(raw: String?): HomeMode = when (raw ?: "today") {
    "today" -> HomeMode.TODAY
    "interesting" -> HomeMode.INTERESTING
    else -> throw ApiException(HttpStatus.BAD_REQUEST, "invalid mode")
}

private fun bounded(value: Int, max: Int, name: String): Int {
    if (value < 1 || value > max) throw ApiException(HttpStatus.BAD_REQUEST, "invalid $name")
    return value
}

private fun parseExcluded(raw: List<String>?): Set<UUID> {
    if (raw.isNullOrEmpty()) return emptySet()
    return raw.map {
        runCatching {
            UUID.fromString(it)
        }.getOrElse { throw ApiException(HttpStatus.BAD_REQUEST, "invalid folder id") }
    }.toSet()
}

private fun parseStrictnessByFolder(raw: Map<String, Double>?): Map<String, Double> {
    if (raw.isNullOrEmpty()) return emptyMap()
    val out = LinkedHashMap<String, Double>()
    for ((folderId, strictness) in raw) {
        if (!strictness.isFinite()) throw ApiException(HttpStatus.BAD_REQUEST, "invalid strictness")
        val id = runCatching { UUID.fromString(folderId) }
            .getOrElse { throw ApiException(HttpStatus.BAD_REQUEST, "invalid folder id") }
        out[id.toString()] = clampInterestingStrictness(strictness).toDouble()
    }
    return out
}

private fun parseWordMap(raw: Map<String, Double>?): Map<String, Double> {
    if (raw.isNullOrEmpty()) return emptyMap()
    if (raw.size > MAX_WORD_MAP) throw ApiException(HttpStatus.BAD_REQUEST, "word map too large")
    val out = LinkedHashMap<String, Double>()
    for ((word, weight) in raw) {
        if (word.isBlank() || !weight.isFinite()) throw ApiException(HttpStatus.BAD_REQUEST, "invalid word map")
        out[word] = weight
    }
    return out
}
