package timesupapi.articles
import java.net.URI

/** Popularity weighting: one point per extra feed, comments capped. */
private const val BASE_POPULARITY = 1
private const val PER_EXTRA_FEED = 3
private const val COMMENT_CAP = 50

/** Affinity boost saturates: log10 scaled, hard-capped at [AFFINITY_MAX]. */
private const val AFFINITY_MAX = 4.0
private const val AFFINITY_SCALE = 1.5

private const val MS_PER_SECOND = 1000.0

private val TRACKING_PARAMS = setOf(
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id",
    "fbclid", "gclid", "yclid", "igshid", "ref", "ref_src", "mc_cid", "mc_eid",
)

fun normalizeLink(url: String): String = try {
    val u = URI(url).toURL()
    val host = u.host.lowercase().removePrefix("www.")
    val path = u.path.replace(Regex("/+$"), "")
    val search = filteredSearch(u.query)
    "$host$path$search"
} catch (_: Exception) {
    url
}

private fun filteredSearch(query: String?): String {
    if (query.isNullOrEmpty()) return ""
    val kept = query.split("&").filter { pair ->
        pair.substringBefore("=").lowercase() !in TRACKING_PARAMS
    }
    return if (kept.isEmpty()) "" else "?" + kept.joinToString("&")
}

fun popularityScore(syndicationCount: Int, comments: Int): Double {
    val extra = maxOf(0, syndicationCount - 1)
    val capped = minOf(maxOf(0, comments), COMMENT_CAP)
    return (BASE_POPULARITY + PER_EXTRA_FEED * extra + capped).toDouble()
}

fun affinityBoostScore(affinity: Double): Double =
    minOf(AFFINITY_MAX, kotlin.math.log10(1 + maxOf(0.0, affinity)) * AFFINITY_SCALE)

/** Velocity counts only within this window; a story older than this gets no bonus. */
private const val VELOCITY_WINDOW_MS = 24 * 3_600_000.0

/** Extra feeds sharing a story within the window, scaled by recency, capped. */
private const val VELOCITY_MAX = 3.0

fun velocityBonus(extraFeedCount: Int, ageMs: Long?): Double {
    if (ageMs == null || ageMs < 0 || ageMs > VELOCITY_WINDOW_MS) return 0.0
    val recency = 1 - ageMs / VELOCITY_WINDOW_MS
    return minOf(VELOCITY_MAX, extraFeedCount * recency)
}

private const val REDDIT_EPOCH = 1_134_028_003.0
private const val HOT_GRAVITY = 90_000.0
private const val NEED_RECENCY_WINDOW_MS = 7.0 * 24 * 3_600_000
private const val NEED_UNREAD_WEIGHT = 0.30
private const val NEED_AFFINITY_WEIGHT = 0.20
private const val NEED_GROWTH_WEIGHT = 0.15
private const val NEED_QUALITY_WEIGHT = 0.20
private const val NEED_RECENCY_WEIGHT = 0.15
private const val NEED_GROWTH_SATURATION = 3.0

fun hotScore(popularity: Double, engagement: Double, publishedMs: Long): Double {
    val p = maxOf(popularity + maxOf(0.0, engagement), 1.0)
    return kotlin.math.log10(p) + (publishedMs / MS_PER_SECOND - REDDIT_EPOCH) / HOT_GRAVITY
}

/**
 * Deterministic per-reader NEED rank. Higher means the reader should see it
 * sooner. Blend (weights sum to 1): unread state, normalized affinity
 * (affinityBoostScore / AFFINITY_MAX), cluster growth saturating at 3,
 * front-page worthy/interest average, and recency decay over a 7-day window.
 * No article body is read.
 */
fun needScore(
    unread: Boolean,
    affinity: Double,
    clusterGrowth: Double,
    worthy: Double,
    interest: Double,
    publishedMs: Long,
    nowMs: Long,
): Double {
    val unreadSignal = if (unread) 1.0 else 0.0
    val affinitySignal = (affinityBoostScore(affinity) / AFFINITY_MAX).coerceIn(0.0, 1.0)
    val growthSignal = saturating(clusterGrowth.coerceAtLeast(0.0), NEED_GROWTH_SATURATION)
    val qualitySignal = ((worthy.coerceIn(0.0, 1.0) + interest.coerceIn(0.0, 1.0)) / 2.0)
    val ageMs = (nowMs - publishedMs).coerceAtLeast(0L).toDouble()
    val recencySignal = (1.0 - ageMs / NEED_RECENCY_WINDOW_MS).coerceIn(0.0, 1.0)
    return NEED_UNREAD_WEIGHT * unreadSignal +
        NEED_AFFINITY_WEIGHT * affinitySignal +
        NEED_GROWTH_WEIGHT * growthSignal +
        NEED_QUALITY_WEIGHT * qualitySignal +
        NEED_RECENCY_WEIGHT * recencySignal
}

private fun saturating(value: Double, scale: Double): Double = when {
    value <= 0.0 -> 0.0
    !value.isFinite() -> 1.0
    else -> value / (value + scale)
}
