package timesupapi.platform

/** URL and HTML safety defaults shared by every platform caller. */
interface LinkSafety {
    fun safeUrl(url: String?): String? = safeHttpUrl(url)

    fun domain(url: String?): String = domainOf(url)

    fun strip(html: String?): String = stripTags(html)

    fun sanitize(html: String?): String = sanitizeHtml(html)
}

object PlatformLinkSafety : LinkSafety
