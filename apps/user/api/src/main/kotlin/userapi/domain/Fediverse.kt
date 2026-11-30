package userapi.domain

/*
 * Pure fediverse-login rules. The host shape and local-username derivation live
 * here so they are tested without a network or a database.
 *
 * Scope is Mastodon-compatible OAuth (`/api/v1/apps`, `/oauth/authorize`,
 * `/oauth/token`, `/api/v1/accounts/verify_credentials`). Lemmy and Misskey are
 * different protocols and are not accepted.
 */

/** A malformed, disallowed, or unresolvable instance host. */
const val FEDIVERSE_ERR_HOST: String = "host"

/** Missing, unknown, expired, or already-used state. */
const val FEDIVERSE_ERR_STATE: String = "state"

/** The instance rejected us, or could not be reached, or returned a bad body. */
const val FEDIVERSE_ERR_REMOTE: String = "remote"

/** The instance reported the user denied (or did not complete) authorization. */
const val FEDIVERSE_ERR_DENIED: String = "denied"

/** Pending fediverse flow lifetime, matching the other short OAuth windows. */
const val FEDIVERSE_PENDING_MAX_AGE_SEC: Int = 10 * 60

/** OAuth scope: read the signing-in account only. No tokens are kept afterwards. */
const val FEDIVERSE_OAUTH_SCOPE: String = "read:accounts"

private const val MAX_HOST_CHARS = 253
private const val MAX_LABEL_CHARS = 63
private const val MAX_ASCII = 127
private const val MIN_TLD_CHARS = 2
private const val MIN_HOST_LABELS = 2
private const val USERNAME_MIN = 3
private const val USERNAME_MAX = 32
private const val MAX_USERNAME_COLLISIONS = 50

/** Single-label or private hosts that are never a public instance. */
private val RESERVED_SUFFIXES = setOf(
    "localhost", "local", "localdomain", "internal", "intranet", "lan", "home",
    "arpa", "onion", "i2p", "test", "invalid", "example",
)

/** Characters that would smuggle a port, path, query, userinfo, or escape out of the host. */
private val FORBIDDEN_HOST_CHARS = setOf('/', '\\', '?', '#', ':', '@')

private val DNS_LABEL = Regex("[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?")
private val IPV4 = Regex("""(\d{1,3}\.){3}\d{1,3}""")

/**
 * Normalize an instance host, or null if it is not an allowed public DNS name.
 *
 * Accepts `mastodon.social`, `mastodon.social/`, `@user@mastodon.social`,
 * `user@mastodon.social`, `@mastodon.social`, and `https://mastodon.social`.
 * Rejects anything that would let the caller pick a non-https scheme, a port, a
 * path, a userinfo segment, an IP literal, a localhost/private suffix, a
 * single-label host, non-ASCII, or an over-long name. This is the shape half of
 * SSRF defence; the client separately resolves and rejects private addresses.
 *
 * IDN names must already be punycode; non-ASCII is refused.
 */
fun normalizeInstanceHost(raw: String?): String? {
    val host = canonicalHost(raw) ?: return null
    if (!hostShapeAllowed(host) || !notIpOrReserved(host) || !labelsAllowed(host)) return null
    return host
}

/** Lowercase, scheme-stripped, handle-stripped, trailing-slash-trimmed; null if empty. */
private fun canonicalHost(raw: String?): String? {
    if (raw.isNullOrBlank()) return null
    var host = raw.trim().lowercase().removePrefix("https://").removePrefix("http://").trimEnd('/')
    if (host.startsWith('@')) host = host.removePrefix("@")
    if (host.contains('@')) host = host.substringAfterLast('@')
    return host.ifEmpty { null }
}

private fun hostShapeAllowed(host: String): Boolean = host.length <= MAX_HOST_CHARS &&
    host.all { it.code <= MAX_ASCII && !it.isWhitespace() } &&
    host.none { it in FORBIDDEN_HOST_CHARS }

private fun notIpOrReserved(host: String): Boolean =
    !host.startsWith('[') && !host.endsWith(']') && !IPV4.matches(host) &&
        !host.contains("..") && host !in RESERVED_SUFFIXES

private fun labelsAllowed(host: String): Boolean {
    val labels = host.split('.')
    if (labels.size < MIN_HOST_LABELS) return false
    if (labels.any { it.isEmpty() || it.length > MAX_LABEL_CHARS || !DNS_LABEL.matches(it) }) return false
    if (labels.last().length < MIN_TLD_CHARS || labels.last().all { it.isDigit() }) return false
    return labels.first() !in RESERVED_SUFFIXES && labels.last() !in RESERVED_SUFFIXES
}

/**
 * Derive a local username from a fediverse `acct`, or null if no valid name is
 * available after [MAX_USERNAME_COLLISIONS] attempts.
 *
 * The result always satisfies [validUsername]. `acct` is used only for the name;
 * identity is keyed separately on `(host, remote_account_id)`. A fediverse name
 * never claims an existing local username — [taken] reports names already used,
 * and a collision gets a numeric suffix.
 */
fun deriveLocalUsername(acct: String, taken: (String) -> Boolean): String? {
    val base = sanitizeUsernameBase(acct)
    var n = 1
    while (n <= MAX_USERNAME_COLLISIONS) {
        // `candidateUsername` keeps the letter-first, bounded stem, so every
        // candidate satisfies `validUsername` by construction; only `taken` varies.
        val candidate = candidateUsername(base, n)
        if (!taken(candidate)) return candidate
        n++
    }
    return null
}

/** Cleaned, length-bounded, letter-first stem. Never empty. */
private fun sanitizeUsernameBase(acct: String): String {
    val local = acct.trim().lowercase().substringBefore('@')
    val cleaned = buildString {
        for (c in local) if (c in 'a'..'z' || c in '0'..'9' || c == '_') append(c)
    }
    var base = if (cleaned.isEmpty() || cleaned.first() !in 'a'..'z') "u$cleaned" else cleaned
    base = base.take(USERNAME_MAX)
    while (base.length < USERNAME_MIN) base += "_"
    return base
}

/** Suffix `n==1` keeps the base; `n>1` appends `n`, trimming to stay within the cap. */
private fun candidateUsername(base: String, n: Int): String {
    if (n <= 1) return base.take(USERNAME_MAX)
    val suffix = n.toString()
    return base.take(USERNAME_MAX - suffix.length) + suffix
}
