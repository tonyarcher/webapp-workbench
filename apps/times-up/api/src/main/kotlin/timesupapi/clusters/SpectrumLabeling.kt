package timesupapi.clusters
import java.net.URI

private const val MIN_TITLE_DEDUP_LEN = 24

private val OPINION_SEGMENTS = setOf("opinion", "op-ed", "oped", "editorial", "commentary")

internal fun dedupKey(row: TopicClusterMemberRepo.StorylineRow): String {
    val norm = row.normLink?.takeIf { it.isNotBlank() }
    if (norm != null) return "link:$norm"
    val title = normalizeTitleKey(row.title)
    return if (title != null) "title:$title" else "id:${row.id}"
}

internal fun normalizeTitleKey(title: String): String? {
    val normalized = title.lowercase().replace(Regex("[^a-z0-9]+"), " ")
        .trim().replace(Regex("\\s+"), " ")
    return normalized.takeIf { it.length >= MIN_TITLE_DEDUP_LEN }
}

internal fun isOpinionLink(link: String?): Boolean {
    if (link.isNullOrBlank()) return false
    val path = try {
        URI(link).path ?: link.lowercase()
    } catch (_: Exception) {
        link.lowercase()
    }
    return path.lowercase().split('/').any { it in OPINION_SEGMENTS }
}

internal fun canonicalOf(group: List<TopicClusterMemberRepo.StorylineRow>): TopicClusterMemberRepo.StorylineRow =
    group.sortedWith(
        compareByDescending<TopicClusterMemberRepo.StorylineRow> { it.hot }
            .thenByDescending { it.publishedAt }
            .thenBy { it.id },
    ).first()

internal fun spectrumLabel(
    row: TopicClusterMemberRepo.StorylineRow,
    canonical: TopicClusterMemberRepo.StorylineRow?,
    multiFeed: Boolean,
): String = when {
    isOpinionLink(row.link) -> "opinion"
    multiFeed && canonical != null && canonical.id != row.id -> "wire"
    multiFeed && canonical != null && isPrimary(row, canonical) -> "primary"
    else -> "reporting"
}

internal fun isPrimary(
    row: TopicClusterMemberRepo.StorylineRow,
    canonical: TopicClusterMemberRepo.StorylineRow,
): Boolean {
    if (row.id != canonical.id) return false
    val host = row.normLink?.substringBefore('/')?.lowercase() ?: return false
    return timesupapi.platform.domainOf(row.link).lowercase() == host
}

internal fun pieceComparator(): Comparator<SpectrumPieceJson> =
    compareByDescending<SpectrumPieceJson> { labelRank(it.label) }.thenBy { it.publishedAt }

private const val RANK_PRIMARY = 3
private const val RANK_REPORTING = 2
private const val RANK_WIRE = 1

private fun labelRank(label: String): Int = when (label) {
    "primary" -> RANK_PRIMARY
    "reporting" -> RANK_REPORTING
    "wire" -> RANK_WIRE
    else -> 0
}
