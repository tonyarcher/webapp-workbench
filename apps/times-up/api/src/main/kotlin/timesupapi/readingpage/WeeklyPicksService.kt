package timesupapi.readingpage

import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import timesupapi.articles.ArticleRepo
import timesupapi.highlights.ArticleHighlightRepo
import timesupapi.newsletter.sha256Hex
import timesupapi.platform.ApiException
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.UUID

private val SLUG_PATTERN: Regex = Regex("^[a-z0-9][a-z0-9-]{2,40}$")
private const val WINDOW_DAYS = 7L
private const val SECONDS_PER_DAY = 86_400L

/** Auto-built weekly picks page: opt-in per user with a custom slug, rebuilt
 *  on a weekly tick from that week's highlights, served through the existing
 *  tokenized /reading/{slug} route. Disable deletes the page instantly. */
@Service
class WeeklyPicksService(
    private val settingsRepo: WeeklyPicksSettingsRepo,
    private val pages: PublishedPageRepo,
    private val highlights: ArticleHighlightRepo,
    private val articles: ArticleRepo,
    private val audit: timesupapi.policy.AuditService,
) {
    private val builder = WeeklyPicksBuilder(highlights, articles)

    internal var clock: () -> Instant = { Instant.now() }

    fun status(userId: UUID): WeeklyPicksJson {
        val settings = settingsRepo.findByUserId(userId)
        if (settings == null || !settings.enabled) {
            return WeeklyPicksJson(enabled = false, slug = settings?.slug)
        }
        return WeeklyPicksJson(enabled = true, slug = settings.slug)
    }

    @Transactional
    fun enable(userId: UUID, rawSlug: String?): WeeklyPicksJson {
        val slug = validateWeeklySlug(rawSlug)
        val prior = settingsRepo.findByUserId(userId)
        val existingPage = pages.findBySlug(slug)
        // Only our own weekly page (settings already point at this slug) may be
        // reused; any other page at the slug is taken, manual pages included.
        if (existingPage != null && prior?.slug != slug) {
            throw ApiException(HttpStatus.CONFLICT, "slug is taken")
        }
        return try {
            enableLocked(userId, slug, prior, existingPage)
        } catch (err: org.springframework.dao.DataIntegrityViolationException) {
            throw ApiException(HttpStatus.CONFLICT, "slug is taken", err)
        }
    }

    private fun enableLocked(
        userId: UUID,
        slug: String,
        prior: WeeklyPicksSettingsEntity?,
        existingPage: PublishedPageEntity?,
    ): WeeklyPicksJson {
        val page = existingPage ?: builder.newPage(userId, slug, clock())
        val token = newWeeklyToken()
        page.tokenHash = sha256Hex(token)
        page.html = builder.buildHtml(userId, slug, clock())
        pages.save(page)
        val settings = prior ?: WeeklyPicksSettingsEntity(userId = userId, slug = slug)
        if (settings.slug != slug) {
            // Renaming: the old slug's page must not keep serving.
            pages.findBySlug(settings.slug)?.let { old ->
                if (old.userId == userId) pages.delete(old)
            }
        }
        settings.slug = slug
        settings.enabled = true
        settings.nextBuildAt = clock().plusSeconds(WINDOW_DAYS * SECONDS_PER_DAY)
        settingsRepo.save(settings)
        audit.record(userId, "weekly.enable", slug)
        return WeeklyPicksJson(enabled = true, slug = slug, token = token, path = weeklyPublicPath(slug, token))
    }

    @Transactional
    fun disable(userId: UUID) {
        val settings = settingsRepo.findByUserId(userId) ?: return
        settings.enabled = false
        settings.nextBuildAt = null
        settingsRepo.save(settings)
        pages.findBySlug(settings.slug)?.let { page ->
            if (page.userId == userId) pages.delete(page)
        }
        audit.record(userId, "weekly.disable", settings.slug)
    }

    @Transactional
    fun regenerate(userId: UUID): WeeklyPicksJson {
        val settings = enabledSettings(userId)
        val page = ownedPage(settings, userId)
        val token = newWeeklyToken()
        page.tokenHash = sha256Hex(token)
        pages.save(page)
        audit.record(userId, "weekly.regenerate", settings.slug)
        return WeeklyPicksJson(
            enabled = true,
            slug = settings.slug,
            token = token,
            path = weeklyPublicPath(settings.slug, token),
        )
    }

    /** Rebuild every enabled page whose weekly slot is due. Returns rebuilt count.
     *  Per-item isolation: one bad row never blocks the rest of the tick. A
     *  missing page row self-disables the settings (its token is unknowable). */
    fun rebuildDue(now: Instant): Int {
        val due = settingsRepo.findByEnabledTrueAndNextBuildAtLessThanEqual(now)
        var rebuilt = 0
        for (settings in due) {
            try {
                if (rebuildOne(settings, now)) rebuilt += 1
            } catch (@Suppress("TooGenericExceptionCaught") err: Exception) {
                val msg = (err.message ?: "error")
                    .replace("\\", "\\\\")
                    .replace('"', '\'')
                    .replace("\n", " ")
                System.err.println("""{"level":"error","msg":"weekly picks rebuild failed","err":"$msg"}""")
                continue
            }
        }
        return rebuilt
    }

    private fun rebuildOne(settings: WeeklyPicksSettingsEntity, now: Instant): Boolean {
        val page = pages.findBySlug(settings.slug)
        if (page == null) {
            settings.enabled = false
            settings.nextBuildAt = null
            settingsRepo.save(settings)
            return false
        }
        page.html = builder.buildHtml(settings.userId, settings.slug, now)
        pages.save(page)
        settings.nextBuildAt = now.plusSeconds(WINDOW_DAYS * SECONDS_PER_DAY)
        settingsRepo.save(settings)
        return true
    }

    private fun enabledSettings(userId: UUID): WeeklyPicksSettingsEntity {
        val settings = settingsRepo.findByUserId(userId)
        if (settings == null || !settings.enabled) throw ApiException(HttpStatus.NOT_FOUND, "page not found")
        return settings
    }

    private fun ownedPage(settings: WeeklyPicksSettingsEntity, userId: UUID): PublishedPageEntity {
        val page = pages.findBySlug(settings.slug)
            ?: throw ApiException(HttpStatus.NOT_FOUND, "page not found")
        if (page.userId != userId) throw ApiException(HttpStatus.NOT_FOUND, "page not found")
        return page
    }
}

private val DAY_FORMAT: DateTimeFormatter = DateTimeFormatter.ISO_LOCAL_DATE

internal fun windowLabel(start: Instant, end: Instant): String {
    val from = start.atZone(ZoneOffset.UTC).format(DAY_FORMAT)
    val to = end.atZone(ZoneOffset.UTC).format(DAY_FORMAT)
    return "Week of $from to $to"
}
