package timesupapi.highlights

data class CreateHighlightBody(
    val quote: String = "",
    val prefix: String? = null,
    val suffix: String? = null,
    val color: String = "yellow",
    val note: String? = null,
)

data class UpdateHighlightBody(val color: String? = null, val note: String? = null)

data class HighlightJson(
    val id: String,
    val articleId: String,
    val quote: String,
    val prefix: String?,
    val suffix: String?,
    val color: String,
    val note: String?,
    val createdAt: Long,
)

data class NoteJson(
    val id: String,
    val articleId: String,
    val quote: String,
    val prefix: String?,
    val suffix: String?,
    val color: String,
    val note: String?,
    val createdAt: Long,
    val articleTitle: String,
    val feedId: String,
    val feedTitle: String?,
    val publishedAt: Long,
)
