package timesupapi.entities

data class EntityIndexEntryJson(
    val key: String,
    val kind: String,
    val label: String,
    val mentionCount: Long,
    val sourceCount: Long,
    val firstSeen: Long,
    val lastSeen: Long,
    val muted: Boolean = false,
)

data class EntitiesIndexJson(val entities: List<EntityIndexEntryJson>)

data class DossierArticleJson(
    val articleId: String,
    val title: String,
    val link: String? = null,
    val feedTitle: String? = null,
    val publishedAt: Long,
)

data class DossierMonthJson(val month: String, val count: Int)

data class RelatedEntityJson(val key: String, val kind: String, val label: String, val count: Long)

data class DossierJson(
    val key: String,
    val kind: String,
    val label: String,
    val mentionCount: Int,
    val sourceCount: Int,
    val firstSeen: Long,
    val lastSeen: Long,
    val muted: Boolean,
    val keyStories: List<DossierArticleJson>,
    val recentMentions: List<DossierArticleJson>,
    val mentionsByMonth: List<DossierMonthJson>,
    val related: List<RelatedEntityJson>,
    val openQuestions: List<String>,
)

data class EntityMuteJson(val entityKey: String, val muted: Boolean, val forgotten: Boolean)
