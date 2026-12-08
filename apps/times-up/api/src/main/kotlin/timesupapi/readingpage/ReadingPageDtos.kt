package timesupapi.readingpage

data class PublishBody(
    val slug: String = "",
    val title: String = "",
    val html: String = "",
    val boardId: String? = null,
)

data class PublishResult(val slug: String, val token: String)

data class PublishedPageJson(val slug: String, val title: String, val boardId: String?, val createdAt: Long)
