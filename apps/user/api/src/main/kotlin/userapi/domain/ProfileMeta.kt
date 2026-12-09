package userapi.domain

/** Max length of the saved apps-launcher filter text. */
const val APPS_FILTER_MAX: Int = 100

/** Max pinned apps kept on a profile. The catalog is small; this stops abuse. */
const val APPS_PINNED_MAX: Int = 32

private val APP_ID_SLUG = Regex("^[a-z0-9]+(?:-[a-z0-9]+)*$")

/**
 * Normalize a launcher filter, or null when it is too long.
 * The text is trimmed; an all-blank value is a valid empty filter.
 */
fun validAppsFilter(raw: String): String? {
    val trimmed = raw.trim()
    return if (trimmed.length <= APPS_FILTER_MAX) trimmed else null
}

/**
 * Normalize pinned app ids: keep catalog-slug shape, drop duplicates in
 * first-seen order. Returns null when any id is malformed or the list is
 * longer than [APPS_PINNED_MAX] (so a bad client gets a 400, not truncation).
 */
fun validAppsPinned(raw: List<String>): List<String>? {
    if (raw.size > APPS_PINNED_MAX) return null
    if (raw.any { !APP_ID_SLUG.matches(it) }) return null
    return raw.distinct()
}
