package timesupapi.viewsettings

import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException
import java.util.UUID

const val MAX_VIEW_SETTING_CHARS: Int = 16_384
private const val MAX_PAGE_SIZE = 1000
private const val MIN_CARD_COLS = 2
private const val MAX_CARD_COLS = 6
const val ALL_VIEW_KIND = "all"
const val DEFAULT_VIEW_KIND = "default"

private val UUID_KINDS = setOf("folder", "feed", "interesting", "saved-search")
private val LIST_VIEWS = setOf("detailed", "headline", "cards", "slideshow")
private val DENSITIES = setOf("comfortable", "compact")
private val SORTS = setOf("hot", "newest", "oldest", "need")
private val BOOLEAN_FIELDS = setOf("unreadOnly", "hideRead", "markOnScroll", "priorityOnly")

/** A parsed view key: "folder:<uuid>", "feed:<uuid>", "interesting:<uuid>", "saved-search:<id>", "all", or "default". */
data class ViewKey(val kind: String, val id: String) {
    val storageKey: String
        get() = if (kind == ALL_VIEW_KIND || kind == DEFAULT_VIEW_KIND) kind else "$kind:$id"
}

fun parseViewKey(raw: String): ViewKey {
    if (raw == ALL_VIEW_KIND) return ViewKey(ALL_VIEW_KIND, "")
    if (raw == DEFAULT_VIEW_KIND) return ViewKey(DEFAULT_VIEW_KIND, "")
    val kind = raw.substringBefore(':', "")
    val value = raw.substringAfter(':', "")
    if (kind in UUID_KINDS) {
        val id = runCatching { UUID.fromString(value) }.getOrElse {
            throw ApiException(HttpStatus.BAD_REQUEST, "invalid view id")
        }
        return ViewKey(kind, id.toString())
    }
    throw ApiException(HttpStatus.BAD_REQUEST, "invalid view key")
}

fun storageKeyOf(kind: String, id: String): String =
    if (kind == ALL_VIEW_KIND || kind == DEFAULT_VIEW_KIND) kind else "$kind:$id"

/** JSON merge-patch: a null field removes it, everything else replaces it. */
fun mergeViewSettings(existing: Map<String, Any?>, patch: Map<String, Any?>): MutableMap<String, Any?> {
    val out = LinkedHashMap(existing)
    for ((key, value) in patch) {
        if (value == null) out.remove(key) else out[key] = value
    }
    return out
}

/**
 * Known fields are checked; unknown ones pass through so a newer client can
 * add a setting before the server knows it. Defaults stay client-side.
 */
fun validateViewSettings(settings: Map<String, Any?>) {
    for ((field, value) in settings) {
        if (value != null) validateViewSetting(field, value)
    }
}

private fun validateViewSetting(field: String, value: Any?) {
    when (field) {
        "listView" -> requireOneOf(field, value, LIST_VIEWS)
        "density" -> requireOneOf(field, value, DENSITIES)
        "sort" -> requireOneOf(field, value, SORTS)
        "pageSize" -> requireInt(field, value, 1, MAX_PAGE_SIZE)
        "maxCardCols" -> requireInt(field, value, MIN_CARD_COLS, MAX_CARD_COLS)
        in BOOLEAN_FIELDS -> if (value !is Boolean) throw invalid(field)
        else -> Unit
    }
}

private fun requireOneOf(field: String, value: Any?, allowed: Set<String>) {
    if (value !is String || value !in allowed) throw invalid(field)
}

private fun requireInt(field: String, value: Any?, min: Int, max: Int) {
    val number = value as? Number ?: throw invalid(field)
    val int = number.toInt()
    if (number.toDouble() != int.toDouble() || int < min || int > max) throw invalid(field)
}

private fun invalid(field: String): ApiException = ApiException(HttpStatus.BAD_REQUEST, "invalid view setting: $field")
