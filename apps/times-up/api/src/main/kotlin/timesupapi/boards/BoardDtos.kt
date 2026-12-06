package timesupapi.boards
data class BoardJson(
    val id: String,
    val title: String,
    val createdAt: Long,
    val sortOrder: Int,
    val shared: Boolean = false,
)

data class BoardShareJson(val token: String)

data class SharedBoardJson(val title: String, val entries: List<BoardEntryJson>)

data class BoardListJson(val items: List<BoardJson>)

data class BoardEntryJson(
    val id: String,
    val articleId: String,
    val feedId: String? = null,
    val feedTitle: String? = null,
    val title: String,
    val link: String? = null,
    val author: String? = null,
    val summary: String? = null,
    val content: String? = null,
    val contentPending: Boolean = false,
    val published: Long? = null,
    val note: String = "",
    val addedAt: Long,
    val sortOrder: Int = 0,
)

data class BoardEntryListJson(val items: List<BoardEntryJson>)

data class BoardEntryBody(val articleId: String?)

data class BoardNoteBody(val note: String?)

data class BoardArticleIdsBody(val articleIds: List<String>?)

data class SnapshotContentJson(val content: String?)

data class BoardEvidencePinJson(
    val id: String,
    val boardId: String,
    val articleId: String,
    val articleTitle: String,
    val feedTitle: String? = null,
    val link: String? = null,
    val evidenceId: String,
    val kind: String,
    val text: String,
    val note: String = "",
    val addedAt: Long,
    val sortOrder: Int = 0,
)

data class BoardEvidencePinListJson(val items: List<BoardEvidencePinJson>)

data class BoardEvidencePinBody(val articleId: String?, val evidenceId: String?)

data class BoardEvidencePinIdsBody(val pinIds: List<String>?)
