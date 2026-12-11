package userapi.domain

/** The accounts app itself; holding the admin role here grants grant management. */
const val ADMIN_APP: String = "user-web"

/** The role that may list, add, and revoke grants through the admin API. */
const val ADMIN_ROLE: String = "admin"

const val DEFAULT_ROLE: String = "viewer"

private val APP_NAME = Regex("^[a-z0-9][a-z0-9-]{0,63}$")
private val ROLE_NAME = Regex("^[a-z][a-z0-9-]{0,31}$")

/** A normalized app slug (the value in oauth client ids and grant rows), or null. */
fun validAppName(raw: String): String? {
    val app = raw.trim().lowercase()
    return if (APP_NAME.matches(app)) app else null
}

/** A normalized role slug, or null. Roles are data; new roles need no code change. */
fun validRoleName(raw: String): String? {
    val role = raw.trim().lowercase()
    return if (ROLE_NAME.matches(role)) role else null
}
