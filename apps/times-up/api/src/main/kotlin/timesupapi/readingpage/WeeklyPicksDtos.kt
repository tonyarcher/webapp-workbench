package timesupapi.readingpage

data class WeeklyPicksJson(
    val enabled: Boolean,
    val slug: String?,
    /** Shown once at enable/regenerate; the stored token is hashed. */
    val token: String? = null,
    val path: String? = null,
)

data class WeeklyPicksEnableBody(val slug: String? = null)
