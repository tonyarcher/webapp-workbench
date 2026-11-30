package userapi.domain

/**
 * Return paths stay printable and bounded: no control chars, no long URLs.
 *
 * The ceiling is 1024, matching the app's `return-path.ts`. The longest
 * legitimate value is a full OAuth authorize URL (client_id, code_challenge,
 * an encoded redirect_uri, response_type, scope and state measured 287 for the
 * log viewer), so 256 silently dropped real flows. 1024 leaves ample room
 * while keeping a real bound; the shape checks below are the open-redirect
 * defence, not the length.
 */
private const val MAX_RETURN_PATH_CHARS = 1024
private const val MAX_CONTROL_CODE = 31

fun safeReturnPath(raw: String?): String? {
    if (raw.isNullOrBlank() || raw.length > MAX_RETURN_PATH_CHARS) return null
    if (!raw.startsWith("/")) return null
    if (raw.startsWith("//") || raw.startsWith("/\\")) return null
    if (raw.contains("://") || raw.contains('\\')) return null
    if (raw.any { it.isWhitespace() || it.code <= MAX_CONTROL_CODE }) return null
    return raw
}
