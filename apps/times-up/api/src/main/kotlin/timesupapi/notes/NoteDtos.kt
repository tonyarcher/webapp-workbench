package timesupapi.notes

data class UserNoteJson(val articleId: String, val body: String, val updatedAt: Long)

data class UserNoteListJson(val items: List<UserNoteJson>)

data class NoteBody(val body: String? = null, val baseUpdatedAt: Long? = null)
