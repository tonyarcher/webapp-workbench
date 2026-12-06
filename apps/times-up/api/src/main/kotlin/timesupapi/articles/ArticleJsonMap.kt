package timesupapi.articles
fun ArticleEntity.toJson(
    state: ArticleStateEntity?,
    scores: ArticleScoreEntity? = null,
    clusterLabel: String? = null,
    clusterGrowth: Double? = null,
    affinity: Double? = null,
): ArticleJson = ArticleJson(
    id = id,
    feedId = feedId.toString(),
    guid = guid,
    title = title,
    published = publishedAt.toEpochMilli(),
    fetchedAt = fetchedAt.toEpochMilli(),
    read = if (state?.read == true) 1 else 0,
    starred = state?.starred == true,
    popularity = popularity.toDouble(),
    hot = hot.toDouble(),
    link = link,
    author = author,
    summary = summary,
    content = null,
    image = image,
    normLink = normLink,
    comments = comments,
    engagement = engagement.toDouble().takeIf { it != 0.0 },
    scores = scores?.toScoresJson(),
    clusterLabel = clusterLabel,
    clusterGrowth = clusterGrowth,
    affinity = affinity,
    bodyWords = bodyWords,
)

fun ArticleListRow.toJson(
    state: ArticleStateEntity?,
    scores: ArticleScoreEntity? = null,
    clusterLabel: String? = null,
    clusterGrowth: Double? = null,
    affinity: Double? = null,
): ArticleJson = ArticleJson(
    id = id,
    feedId = feedId.toString(),
    guid = guid,
    title = title,
    published = publishedAt.toEpochMilli(),
    fetchedAt = fetchedAt.toEpochMilli(),
    read = if (state?.read == true) 1 else 0,
    starred = state?.starred == true,
    popularity = popularity.toDouble(),
    hot = hot.toDouble(),
    link = link,
    author = author,
    summary = summary,
    content = null,
    image = image,
    normLink = normLink,
    comments = comments,
    engagement = engagement.toDouble().takeIf { it != 0.0 },
    scores = scores?.toScoresJson(),
    clusterLabel = clusterLabel,
    clusterGrowth = clusterGrowth,
    affinity = affinity,
    bodyWords = bodyWords,
)

private fun ArticleScoreEntity.toScoresJson(): ArticleScoresJson = ArticleScoresJson(
    worthy = worthy ?: 0.0,
    interest = interest ?: 0.0,
    topic = topic,
    popularityOutlook = popularityOutlook ?: 0.0,
    readability = readability ?: 0.0,
    scoredAt = scoredAt?.toEpochMilli(),
    model = model,
)

fun nextCursor(items: List<ArticleEntity>, hasMore: Boolean, sort: ArticleSort): String? {
    if (!hasMore || items.isEmpty()) return null
    val last = items.last()
    return when (sort) {
        ArticleSort.HOT -> encodeCursor(last.hot.toDouble(), last.id)
        ArticleSort.NEED -> null
        else -> encodeCursor(last.publishedAt.toEpochMilli().toDouble(), last.id)
    }
}

@JvmName("nextCursorRows")
fun nextCursor(items: List<ArticleListRow>, hasMore: Boolean, sort: ArticleSort): String? {
    if (!hasMore || items.isEmpty()) return null
    val last = items.last()
    return when (sort) {
        ArticleSort.HOT -> encodeCursor(last.hot.toDouble(), last.id)
        ArticleSort.NEED -> null
        else -> encodeCursor(last.publishedAt.toEpochMilli().toDouble(), last.id)
    }
}
