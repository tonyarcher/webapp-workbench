package timesupapi.readingpage

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleRepo
import timesupapi.highlights.ArticleHighlightEntity
import timesupapi.highlights.ArticleHighlightRepo
import timesupapi.newsletter.sha256Hex
import timesupapi.platform.ApiException
import java.time.Instant
import java.util.Optional
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

class WeeklyPicksServiceTest {
    private val settingsRepo: WeeklyPicksSettingsRepo = mock()
    private val pages: PublishedPageRepo = mock()
    private val highlights: ArticleHighlightRepo = mock()
    private val articles: ArticleRepo = mock()
    private val userId: UUID = UUID.randomUUID()
    private val now: Instant = Instant.parse("2026-12-07T08:00:00Z")
    private val service = WeeklyPicksService(settingsRepo, pages, highlights, articles, mock()).apply {
        clock = { now }
    }

    private fun highlight(quote: String = "memorable line", note: String? = "my note", articleId: String = "a1") =
        ArticleHighlightEntity(userId = userId, articleId = articleId, quote = quote, note = note, createdAt = now)

    private fun stubWeek(rows: List<ArticleHighlightEntity>) {
        whenever(highlights.findByUserIdAndCreatedAtBetweenOrderByCreatedAtDesc(any(), any(), any()))
            .thenReturn(rows)
        whenever(articles.findById(any<String>())).thenAnswer { invocation ->
            val id = invocation.getArgument<String>(0)
            Optional.of(
                ArticleEntity(
                    id = id,
                    feedId = UUID.randomUUID(),
                    guid = id,
                    title = "Title $id",
                    link = "https://example.com/$id",
                ),
            )
        }
    }

    @Test
    fun enableCreatesPageSettingsAndReturnsLinkOnce() {
        whenever(pages.findBySlug("my-weekly")).thenReturn(null)
        whenever(pages.save(any<PublishedPageEntity>())).thenAnswer { inv ->
            (inv.arguments[0] as PublishedPageEntity).apply { id = UUID.randomUUID() }
        }
        whenever(settingsRepo.findByUserId(userId)).thenReturn(null)
        stubWeek(listOf(highlight()))
        val result = service.enable(userId, "My-Weekly")
        assertEquals(true, result.enabled)
        assertEquals("my-weekly", result.slug)
        assertTrue(result.path!!.contains("/reading/my-weekly?t="))
        val pageCaptor = org.mockito.kotlin.argumentCaptor<PublishedPageEntity>()
        verify(pages, org.mockito.kotlin.times(1)).save(pageCaptor.capture())
        val savedPage = pageCaptor.allValues.last()
        assertEquals(sha256Hex(result.token!!), savedPage.tokenHash)
        assertTrue(savedPage.html.contains("memorable line"))
        assertTrue(savedPage.html.contains("Week of 2026-11-30 to 2026-12-07"))
        val settingsCaptor = org.mockito.kotlin.argumentCaptor<WeeklyPicksSettingsEntity>()
        verify(settingsRepo).save(settingsCaptor.capture())
        assertEquals(now.plusSeconds(7 * 86_400L), settingsCaptor.firstValue.nextBuildAt)
    }

    @Test
    fun enableRejectsBadSlugAndTakenSlug() {
        assertEquals(
            HttpStatus.BAD_REQUEST,
            assertFailsWith<ApiException> {
                service.enable(userId, "Bad Slug!")
            }.status,
        )
        assertEquals(HttpStatus.BAD_REQUEST, assertFailsWith<ApiException> { service.enable(userId, null) }.status)
        whenever(pages.findBySlug("taken")).thenReturn(
            PublishedPageEntity(userId = UUID.randomUUID(), slug = "taken", tokenHash = "x"),
        )
        assertEquals(HttpStatus.CONFLICT, assertFailsWith<ApiException> { service.enable(userId, "taken") }.status)
    }

    @Test
    fun enableRenameDeletesOldPage() {
        val oldPage = PublishedPageEntity(id = UUID.randomUUID(), userId = userId, slug = "old-slug", tokenHash = "x")
        val settings = WeeklyPicksSettingsEntity(userId = userId, slug = "old-slug", enabled = true)
        whenever(settingsRepo.findByUserId(userId)).thenReturn(settings)
        whenever(pages.findBySlug("old-slug")).thenReturn(oldPage)
        whenever(pages.findBySlug("new-slug")).thenReturn(null)
        whenever(pages.save(any<PublishedPageEntity>())).thenAnswer { inv -> inv.arguments[0] }
        stubWeek(emptyList())
        service.enable(userId, "new-slug")
        verify(pages).delete(oldPage)
        assertEquals("new-slug", settings.slug)
    }

    @Test
    fun disableDeletesPageAndRegenerateRotates() {
        val settings = WeeklyPicksSettingsEntity(userId = userId, slug = "my-weekly", enabled = true)
        val page =
            PublishedPageEntity(
                id = UUID.randomUUID(),
                userId = userId,
                slug = "my-weekly",
                tokenHash = sha256Hex("first"),
            )
        whenever(settingsRepo.findByUserId(userId)).thenReturn(settings)
        whenever(pages.findBySlug("my-weekly")).thenReturn(page)
        val rotated = service.regenerate(userId)
        assertNotEquals(sha256Hex("first"), page.tokenHash)
        assertEquals(sha256Hex(rotated.token!!), page.tokenHash)
        service.disable(userId)
        assertEquals(false, settings.enabled)
        assertEquals(null, settings.nextBuildAt)
        verify(pages).delete(page)
    }

    @Test
    fun regenerateRequiresEnabledOwnedPage() {
        whenever(settingsRepo.findByUserId(userId)).thenReturn(null)
        assertEquals(HttpStatus.NOT_FOUND, assertFailsWith<ApiException> { service.regenerate(userId) }.status)
        val settings = WeeklyPicksSettingsEntity(userId = userId, slug = "mine", enabled = true)
        whenever(settingsRepo.findByUserId(userId)).thenReturn(settings)
        whenever(pages.findBySlug("mine")).thenReturn(
            PublishedPageEntity(userId = UUID.randomUUID(), slug = "mine", tokenHash = "x"),
        )
        assertEquals(HttpStatus.NOT_FOUND, assertFailsWith<ApiException> { service.regenerate(userId) }.status)
    }

    @Test
    fun rebuildDueRebuildsAndAdvances() {
        val settings = WeeklyPicksSettingsEntity(userId = userId, slug = "my-weekly", enabled = true, nextBuildAt = now)
        val page =
            PublishedPageEntity(
                id = UUID.randomUUID(),
                userId = userId,
                slug = "my-weekly",
                tokenHash = "x",
                html = "stale",
            )
        whenever(settingsRepo.findByEnabledTrueAndNextBuildAtLessThanEqual(now)).thenReturn(listOf(settings))
        whenever(pages.findBySlug("my-weekly")).thenReturn(page)
        whenever(pages.save(any<PublishedPageEntity>())).thenAnswer { inv -> inv.arguments[0] }
        stubWeek(listOf(highlight()))
        assertEquals(1, service.rebuildDue(now))
        assertTrue(page.html.contains("memorable line"))
        assertEquals(now.plusSeconds(7 * 86_400L), settings.nextBuildAt)
    }

    @Test
    fun rebuildDueNoneAndMissingArticleSkipped() {
        whenever(settingsRepo.findByEnabledTrueAndNextBuildAtLessThanEqual(now)).thenReturn(emptyList())
        assertEquals(0, service.rebuildDue(now))
        verify(pages, never()).save(any<PublishedPageEntity>())
    }

    @Test
    fun picksCappedAtTwentyFiveAndMissingArticlesSkipped() {
        whenever(settingsRepo.findByUserId(userId)).thenReturn(null)
        whenever(pages.findBySlug("cap-week")).thenReturn(null)
        whenever(pages.save(any<PublishedPageEntity>())).thenAnswer { inv ->
            (inv.arguments[0] as PublishedPageEntity).apply { id = UUID.randomUUID() }
        }
        val rows = (1..30).map { highlight(articleId = "a$it") }
        stubWeek(rows)
        whenever(articles.findById("a30")).thenReturn(Optional.empty())
        service.enable(userId, "cap-week")
        val captor = org.mockito.kotlin.argumentCaptor<PublishedPageEntity>()
        verify(pages, org.mockito.kotlin.times(1)).save(captor.capture())
        val html = captor.allValues.last().html
        assertEquals(25, html.split("<article>").size - 1)
    }

    @Test
    fun enableRejectsOwnManualPageAtSlug() {
        whenever(settingsRepo.findByUserId(userId)).thenReturn(null)
        whenever(pages.findBySlug("mine")).thenReturn(
            PublishedPageEntity(userId = userId, slug = "mine", tokenHash = "x", html = "manual"),
        )
        assertEquals(HttpStatus.CONFLICT, assertFailsWith<ApiException> { service.enable(userId, "mine") }.status)
    }

    @Test
    fun enableMapsSlugRaceToConflict() {
        whenever(settingsRepo.findByUserId(userId)).thenReturn(null)
        whenever(pages.findBySlug("race")).thenReturn(null)
        whenever(pages.save(any<PublishedPageEntity>()))
            .thenThrow(org.springframework.dao.DataIntegrityViolationException("dup"))
        stubWeek(emptyList())
        assertEquals(HttpStatus.CONFLICT, assertFailsWith<ApiException> { service.enable(userId, "race") }.status)
    }

    @Test
    fun rebuildDueMissingPageSelfDisables() {
        val settings = WeeklyPicksSettingsEntity(userId = userId, slug = "ghost", enabled = true, nextBuildAt = now)
        whenever(settingsRepo.findByEnabledTrueAndNextBuildAtLessThanEqual(now)).thenReturn(listOf(settings))
        whenever(pages.findBySlug("ghost")).thenReturn(null)
        assertEquals(0, service.rebuildDue(now))
        assertEquals(false, settings.enabled)
        assertEquals(null, settings.nextBuildAt)
        verify(pages, never()).save(any<PublishedPageEntity>())
    }

    @Test
    fun rebuildDueIsolatesPoisonRow() {
        val bad = WeeklyPicksSettingsEntity(userId = UUID.randomUUID(), slug = "bad", enabled = true, nextBuildAt = now)
        val good = WeeklyPicksSettingsEntity(userId = userId, slug = "good", enabled = true, nextBuildAt = now)
        whenever(settingsRepo.findByEnabledTrueAndNextBuildAtLessThanEqual(now)).thenReturn(listOf(bad, good))
        whenever(pages.findBySlug("bad")).thenReturn(
            PublishedPageEntity(id = UUID.randomUUID(), userId = bad.userId, slug = "bad", tokenHash = "x"),
        )
        whenever(pages.findBySlug("good")).thenReturn(
            PublishedPageEntity(id = UUID.randomUUID(), userId = userId, slug = "good", tokenHash = "x"),
        )
        whenever(pages.save(any<PublishedPageEntity>())).thenAnswer { inv -> inv.arguments[0] }
        whenever(highlights.findByUserIdAndCreatedAtBetweenOrderByCreatedAtDesc(any(), any(), any()))
            .thenAnswer { inv ->
                if (inv.arguments[0] == bad.userId) throw IllegalStateException("boom")
                listOf(highlight())
            }
        stubWeekArticlesOnly()
        assertEquals(1, service.rebuildDue(now))
        assertEquals(now.plusSeconds(7 * 86_400L), good.nextBuildAt)
    }

    private fun stubWeekArticlesOnly() {
        whenever(articles.findById(any<String>())).thenAnswer { inv ->
            val id = inv.getArgument<String>(0)
            Optional.of(
                ArticleEntity(
                    id = id,
                    feedId = UUID.randomUUID(),
                    guid = id,
                    title = "T $id",
                    link = "https://example.com/$id",
                ),
            )
        }
    }

    @Test
    fun enableReusesOwnWeeklyPageAtSameSlug() {
        val settings = WeeklyPicksSettingsEntity(userId = userId, slug = "mine", enabled = true)
        val page = PublishedPageEntity(id = UUID.randomUUID(), userId = userId, slug = "mine", tokenHash = "old")
        whenever(settingsRepo.findByUserId(userId)).thenReturn(settings)
        whenever(pages.findBySlug("mine")).thenReturn(page)
        whenever(pages.save(any<PublishedPageEntity>())).thenAnswer { inv -> inv.arguments[0] }
        stubWeek(emptyList())
        val result = service.enable(userId, "mine")
        assertEquals("mine", result.slug)
        assertNotEquals("old", page.tokenHash)
        verify(pages, never()).delete(any<PublishedPageEntity>())
    }

    @Test
    fun disableWithoutSettingsIsNoop() {
        whenever(settingsRepo.findByUserId(userId)).thenReturn(null)
        service.disable(userId)
        verify(pages, never()).delete(any<PublishedPageEntity>())
    }

    @Test
    fun rebuildDueEmptyWeekStillRebuilds() {
        val settings =
            WeeklyPicksSettingsEntity(userId = userId, slug = "empty-week", enabled = true, nextBuildAt = now)
        val page =
            PublishedPageEntity(
                id = UUID.randomUUID(),
                userId = userId,
                slug = "empty-week",
                tokenHash = "x",
                html = "stale",
            )
        whenever(settingsRepo.findByEnabledTrueAndNextBuildAtLessThanEqual(now)).thenReturn(listOf(settings))
        whenever(pages.findBySlug("empty-week")).thenReturn(page)
        whenever(pages.save(any<PublishedPageEntity>())).thenAnswer { inv -> inv.arguments[0] }
        stubWeek(emptyList())
        assertEquals(1, service.rebuildDue(now))
        assertTrue(page.html.contains("No highlights this week."))
    }

    @Test
    fun entryWithoutLinkRendersPlainTitle() {
        whenever(settingsRepo.findByUserId(userId)).thenReturn(null)
        whenever(pages.findBySlug("no-link")).thenReturn(null)
        whenever(pages.save(any<PublishedPageEntity>())).thenAnswer { inv ->
            (inv.arguments[0] as PublishedPageEntity).apply { id = UUID.randomUUID() }
        }
        whenever(highlights.findByUserIdAndCreatedAtBetweenOrderByCreatedAtDesc(any(), any(), any()))
            .thenReturn(listOf(highlight()))
        whenever(articles.findById(any<String>())).thenAnswer { inv ->
            val id = inv.getArgument<String>(0)
            Optional.of(
                ArticleEntity(id = id, feedId = UUID.randomUUID(), guid = id, title = "No Link Title", link = null),
            )
        }
        service.enable(userId, "no-link")
        val captor = org.mockito.kotlin.argumentCaptor<PublishedPageEntity>()
        verify(pages).save(captor.capture())
        assertTrue(captor.firstValue.html.contains("<h2>No Link Title</h2>"))
    }

    @Test
    fun statusReflectsSettings() {
        whenever(settingsRepo.findByUserId(userId)).thenReturn(null)
        assertEquals(false, service.status(userId).enabled)
        assertEquals(null, service.status(userId).slug)
        whenever(settingsRepo.findByUserId(userId))
            .thenReturn(WeeklyPicksSettingsEntity(userId = userId, slug = "mine", enabled = true))
        val on = service.status(userId)
        assertEquals(true, on.enabled)
        assertEquals("mine", on.slug)
        assertEquals(null, on.token)
    }
}
