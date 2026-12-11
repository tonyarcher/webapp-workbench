package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.anyOrNull
import org.mockito.kotlin.eq
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import timesupapi.ai.AiService
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticlePickRepo
import timesupapi.feeds.FolderFeedRepo
import timesupapi.storage.BodyStore
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.math.abs
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

@ExtendWith(MockitoExtension::class)
class PromotionLaneServiceTest {
    @Mock
    lateinit var interests: InterestRepo

    @Mock
    lateinit var matcher: InterestMatcher

    @Mock
    lateinit var sourcePicks: SourcePickService

    @Mock
    lateinit var articles: ArticlePickRepo

    @Mock
    lateinit var flags: InterestFlagsService

    @Mock
    lateinit var actionLog: InterestActionLogService

    @Mock
    lateinit var mutes: MuteService

    @Mock
    lateinit var folderFeeds: FolderFeedRepo

    @Mock
    lateinit var importance: ImportanceService

    private val now = Instant.parse("2026-11-28T12:00:00Z")
    private val userId = UUID.randomUUID()

    @Test
    fun `lane returns real titles and typed reasons`() {
        stubLane()
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        val service =
            PromotionLaneService(
                interests, matcher, sourcePicks, articles, flags, actionLog, mutes,
                folderFeeds, importance, InterestHighlightService(), CoverageGuard(), CorroborationBoost(),
            )
        service.clock = Clock.fixed(now, ZoneOffset.UTC)

        val lane = service.build(userId)

        assertEquals(2, lane.rows.size)
        assertEquals("Source story", lane.rows.first().title)
        assertEquals("followed source: Reuters", lane.rows.first().reason)
        assertEquals("Reuters", lane.rows.first().sourceLabel)
        val energy = lane.rows.first { it.title == "Energy story" }
        assertTrue(energy.reason.startsWith("matched interest"))
        assertEquals("energy", energy.interestKey)
        assertEquals("Energy", energy.interestLabel)
        assertEquals(lane, service.build(userId))
        verify(actionLog).record(eq(userId), eq("promotion"), eq(2), eq(2), any())
    }

    @Test
    fun `muted candidates are removed before ranking`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(
            listOf(InterestEntity(userId = userId, label = "Energy", key = "energy")),
        )
        whenever(matcher.matchingArticles(setOf("energy"), now.minus(Duration.ofDays(7)).toEpochMilli()))
            .thenReturn(listOf("a1", "a2"))
        whenever(sourcePicks.picks(userId, 200)).thenReturn(emptyList())
        whenever(articles.findAllById(any<Iterable<String>>())).thenReturn(
            listOf(article("a1", "Sponsor Energy", 1), article("a2", "Clean Energy", 2)),
        )
        whenever(
            mutes.veto(eq(userId), eq("Sponsor Energy"), anyOrNull(), anyOrNull(), anyOrNull(), any()),
        ).thenReturn(true)
        val service =
            PromotionLaneService(
                interests, matcher, sourcePicks, articles, flags, actionLog, mutes,
                folderFeeds, importance, InterestHighlightService(), CoverageGuard(), CorroborationBoost(),
            )
        service.clock = Clock.fixed(now, ZoneOffset.UTC)

        val lane = service.build(userId)

        assertEquals(listOf("a2"), lane.rows.map { it.articleId })
    }

    @Test
    fun `mute sync invalidates the daily lane cache`() {
        stubLane()
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        val service =
            PromotionLaneService(
                interests, matcher, sourcePicks, articles, flags, actionLog, mutes,
                folderFeeds, importance, InterestHighlightService(), CoverageGuard(), CorroborationBoost(),
            )
        service.clock = Clock.fixed(now, ZoneOffset.UTC)
        service.build(userId)

        service.invalidate(userId)
        service.build(userId)

        verify(articles, times(2)).findAllById(any<Iterable<String>>())
    }

    @Test
    fun `importance scoring reorders equally ranked lane rows`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(
            listOf(InterestEntity(userId = userId, label = "Energy", key = "energy")),
        )
        whenever(matcher.matchingArticles(setOf("energy"), now.minus(Duration.ofDays(7)).toEpochMilli()))
            .thenReturn(listOf("a1", "a2"))
        whenever(sourcePicks.picks(userId, 200)).thenReturn(emptyList())
        whenever(articles.findAllById(any<Iterable<String>>())).thenReturn(
            listOf(article("a1", "Energy one", 1), article("a2", "Energy two", 1)),
        )
        whenever(importance.score(eq(userId), any()))
            .thenReturn(listOf(ImportanceResult("a1", 0.0, "Energy"), ImportanceResult("a2", 1.0, "Energy")))
        val service =
            PromotionLaneService(
                interests, matcher, sourcePicks, articles, flags, actionLog, mutes,
                folderFeeds, importance, InterestHighlightService(), CoverageGuard(), CorroborationBoost(),
            )
        service.clock = Clock.fixed(now, ZoneOffset.UTC)
        val lane = service.build(userId)
        assertEquals(listOf("a2", "a1"), lane.rows.map { it.articleId })
        val gap = lane.rows[0].score - lane.rows[1].score
        assertTrue(abs(gap - 0.5) < 1e-9, "expected a 0.5 importance gap, got $gap")
        verify(importance).score(eq(userId), any())
    }

    @Test
    fun `lane rows carry the extractive highlight for the matched interest`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(
            listOf(InterestEntity(userId = userId, label = "Energy", key = "energy")),
        )
        whenever(matcher.matchingArticles(setOf("energy"), now.minus(Duration.ofDays(7)).toEpochMilli()))
            .thenReturn(listOf("a1"))
        whenever(sourcePicks.picks(userId, 200)).thenReturn(emptyList())
        val story = article("a1", "Energy story", 1)
        story.excerpt = "Markets fell. Energy prices surged after the announcement."
        whenever(articles.findAllById(any<Iterable<String>>())).thenReturn(listOf(story))
        val service =
            PromotionLaneService(
                interests, matcher, sourcePicks, articles, flags, actionLog, mutes,
                folderFeeds, importance, InterestHighlightService(), CoverageGuard(), CorroborationBoost(),
            )
        service.clock = Clock.fixed(now, ZoneOffset.UTC)
        val lane = service.build(userId)
        assertEquals("Energy prices surged after the announcement.", lane.rows.single().highlight)
    }

    @Test
    fun `host family cap holds back same-domain stories beyond five`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(
            listOf(InterestEntity(userId = userId, label = "Energy", key = "energy")),
        )
        val ids = (1..7).map { "a$it" }
        whenever(matcher.matchingArticles(setOf("energy"), now.minus(Duration.ofDays(7)).toEpochMilli()))
            .thenReturn(ids)
        whenever(sourcePicks.picks(userId, 200)).thenReturn(emptyList())
        val stories = ids.map { id ->
            val story = article(id, "Energy $id", 1)
            story.domain = "news.example.com"
            story
        }
        whenever(articles.findAllById(any<Iterable<String>>())).thenReturn(stories)
        val service =
            PromotionLaneService(
                interests, matcher, sourcePicks, articles, flags, actionLog, mutes,
                folderFeeds, importance, InterestHighlightService(), CoverageGuard(), CorroborationBoost(),
            )
        service.clock = Clock.fixed(now, ZoneOffset.UTC)

        val lane = service.build(userId)

        assertEquals(5, lane.rows.size)
    }

    @Test
    fun `cross-posted stories corroborate each other in the lane`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(
            listOf(InterestEntity(userId = userId, label = "Energy", key = "energy")),
        )
        whenever(matcher.matchingArticles(setOf("energy"), now.minus(Duration.ofDays(7)).toEpochMilli()))
            .thenReturn(listOf("a1", "a2", "a3"))
        whenever(sourcePicks.picks(userId, 200)).thenReturn(emptyList())
        whenever(articles.findAllById(any<Iterable<String>>())).thenReturn(crossPostedStories())
        val service =
            PromotionLaneService(
                interests, matcher, sourcePicks, articles, flags, actionLog, mutes,
                folderFeeds, importance, InterestHighlightService(), CoverageGuard(), CorroborationBoost(),
            )
        service.clock = Clock.fixed(now, ZoneOffset.UTC)

        val lane = service.build(userId)

        val byId = lane.rows.associateBy { it.articleId }
        assertTrue(byId.getValue("a1").score > byId.getValue("a3").score)
        assertTrue(byId.getValue("a1").reason.contains("corroborated by 2 sources"))
        assertFalse(byId.getValue("a3").reason.contains("corroborated"))
    }

    @Test
    fun `blank norm links fall back to canonical urls for corroboration`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(
            listOf(InterestEntity(userId = userId, label = "Energy", key = "energy")),
        )
        whenever(matcher.matchingArticles(setOf("energy"), now.minus(Duration.ofDays(7)).toEpochMilli()))
            .thenReturn(listOf("a1", "a2"))
        whenever(sourcePicks.picks(userId, 200)).thenReturn(emptyList())
        whenever(articles.findAllById(any<Iterable<String>>())).thenReturn(canonicalFallbackStories())
        val service =
            PromotionLaneService(
                interests, matcher, sourcePicks, articles, flags, actionLog, mutes,
                folderFeeds, importance, InterestHighlightService(), CoverageGuard(), CorroborationBoost(),
            )
        service.clock = Clock.fixed(now, ZoneOffset.UTC)

        val lane = service.build(userId)

        assertEquals(2, lane.rows.size)
        assertTrue(lane.rows.all { it.reason.contains("corroborated") })
    }

    @Test
    fun `source-only lane skips importance scoring`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(emptyList())
        whenever(matcher.matchingArticles(emptySet(), now.minus(Duration.ofDays(7)).toEpochMilli()))
            .thenReturn(emptyList())
        whenever(sourcePicks.picks(userId, 200)).thenReturn(
            listOf(SourcePick("a2", "Source story", "Reuters", 1.0, now.toEpochMilli())),
        )
        whenever(articles.findAllById(any<Iterable<String>>())).thenReturn(
            listOf(article("a2", "Source story", 1)),
        )
        val service =
            PromotionLaneService(
                interests, matcher, sourcePicks, articles, flags, actionLog, mutes,
                folderFeeds, importance, InterestHighlightService(), CoverageGuard(), CorroborationBoost(),
            )
        service.clock = Clock.fixed(now, ZoneOffset.UTC)
        val lane = service.build(userId)
        assertEquals(listOf("a2"), lane.rows.map { it.articleId })
        verifyNoInteractions(importance)
    }

    @Test
    fun `promotion list path has no direct body or AiService dependency`() {
        val dependencies = PromotionLaneService::class.java.declaredConstructors.single().parameterTypes
        assertFalse(dependencies.any { it == BodyStore::class.java || it == AiService::class.java })
    }

    @Test
    fun `daily promotion build stays within one second`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(
            listOf(InterestEntity(userId = userId, label = "Energy", key = "energy")),
        )
        val ids = (1..200).map { "a$it" }
        whenever(
            matcher.matchingArticles(setOf("energy"), now.minus(Duration.ofDays(7)).toEpochMilli()),
        ).thenReturn(ids)
        whenever(sourcePicks.picks(userId, 200)).thenReturn(emptyList())
        whenever(articles.findAllById(any<Iterable<String>>())).thenReturn(ids.map { article(it, "Energy $it", 1) })
        val service =
            PromotionLaneService(
                interests, matcher, sourcePicks, articles, flags, actionLog, mutes,
                folderFeeds, importance, InterestHighlightService(), CoverageGuard(), CorroborationBoost(),
            )
        service.clock = Clock.fixed(now, ZoneOffset.UTC)
        val started = System.nanoTime()

        val lane = service.build(userId)
        val elapsed = (System.nanoTime() - started) / 1_000_000L

        assertEquals(20, lane.rows.size)
        assertTrue(elapsed < 1_000L, "promotion build took " + elapsed + "ms")
    }

    @Test
    fun `promotion flag off avoids candidate reads`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, false))
        val service =
            PromotionLaneService(
                interests, matcher, sourcePicks, articles, flags, actionLog, mutes,
                folderFeeds, importance, InterestHighlightService(), CoverageGuard(), CorroborationBoost(),
            )
        service.clock = Clock.fixed(now, ZoneOffset.UTC)

        val lane = service.build(userId)

        assertTrue(lane.rows.isEmpty())
        assertEquals(now.toEpochMilli(), lane.builtAt)
        verifyNoInteractions(interests, matcher, sourcePicks, articles, actionLog, mutes, folderFeeds)
    }

    @Test
    fun `non-positive limit returns empty lane`() {
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(emptyList())
        whenever(
            matcher.matchingArticles(emptySet(), now.minus(Duration.ofDays(7)).toEpochMilli()),
        ).thenReturn(emptyList())
        whenever(sourcePicks.picks(userId, 200)).thenReturn(emptyList())
        whenever(articles.findAllById(any<Iterable<String>>())).thenReturn(emptyList())
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        val service =
            PromotionLaneService(
                interests, matcher, sourcePicks, articles, flags, actionLog, mutes,
                folderFeeds, importance, InterestHighlightService(), CoverageGuard(), CorroborationBoost(),
            )
        service.clock = Clock.fixed(now, ZoneOffset.UTC)

        assertTrue(service.build(userId, 0).rows.isEmpty())
    }

    private fun canonicalFallbackStories(): List<ArticleEntity> {
        val first = article("a1", "Energy one", 1).apply {
            normLink = ""
            canonicalUrl = "https://example.com/shared"
        }
        val second = article("a2", "Energy two", 1).apply {
            normLink = "https://example.com/shared"
            canonicalUrl = "https://example.com/shared"
        }
        return listOf(first, second)
    }

    private fun crossPostedStories(): List<ArticleEntity> {
        val first = article("a1", "Energy one", 1).apply { normLink = "https://example.com/story" }
        val second = article("a2", "Energy two", 1).apply { normLink = "https://example.com/story" }
        val solo = article("a3", "Energy solo", 1).apply { normLink = "https://example.com/solo" }
        return listOf(first, second, solo)
    }

    private fun stubLane() {
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(
            listOf(InterestEntity(userId = userId, label = "Energy", key = "energy")),
        )
        whenever(matcher.matchingArticles(setOf("energy"), now.minus(Duration.ofDays(7)).toEpochMilli()))
            .thenReturn(listOf("a1"))
        whenever(sourcePicks.picks(userId, 200)).thenReturn(
            listOf(SourcePick("a2", "Source story", "Reuters", 1.0, now.toEpochMilli())),
        )
        whenever(articles.findAllById(any<Iterable<String>>())).thenReturn(
            listOf(
                article("a1", "Energy story", 1),
                article("a2", "Source story", 2),
            ),
        )
    }

    private fun article(id: String, title: String, hoursAgo: Long) = ArticleEntity(
        id = id,
        feedId = UUID.randomUUID(),
        title = title,
        publishedAt = now.minus(Duration.ofHours(hoursAgo)),
        hot = 100f,
    )
}
