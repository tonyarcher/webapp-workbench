package timesupapi.editions

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.doCallRealMethod
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import org.springframework.data.domain.Pageable
import org.springframework.data.domain.Sort
import org.springframework.data.jpa.domain.Specification
import org.springframework.http.HttpStatus
import timesupapi.ai.AiConfig
import timesupapi.ai.AiQuotaRepo
import timesupapi.ai.AiQuotaService
import timesupapi.ai.AiService
import timesupapi.articles.ArticleListQuery
import timesupapi.articles.ArticleListRow
import timesupapi.feeds.AffinityRepo
import timesupapi.feeds.FolderFeedRepo
import timesupapi.feeds.FolderRepo
import timesupapi.platform.ApiException
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private val AGENT_NOW: Instant = Instant.parse("2026-09-13T12:00:00Z")
private val AGENT_UID: UUID = UUID.fromString("33333333-3333-3333-3333-333333333333")

private fun agentArticle(id: String, norm: String?, feed: UUID, hoursAgo: Long = 1): ArticleListRow {
    val at = AGENT_NOW.minus(Duration.ofHours(hoursAgo))
    return ArticleListRow(
        id = id,
        feedId = feed,
        guid = "g-$id",
        title = "t-$id",
        link = null,
        normLink = norm,
        domain = null,
        author = null,
        summary = "summary $id",
        excerpt = null,
        image = null,
        comments = null,
        publishedAt = at,
        fetchedAt = at,
        popularity = 5f,
        engagement = 2f,
        hot = 6_300f,
    )
}

/** Agent-composed flow: ranked bundle out, curated paper back in (issue #286). */
@ExtendWith(MockitoExtension::class)
class EditionAgentTest {
    @Mock
    lateinit var articles: ArticleListQuery

    @Mock
    lateinit var affinity: AffinityRepo

    @Mock
    lateinit var folders: FolderRepo

    @Mock
    lateinit var folderFeeds: FolderFeedRepo

    @Mock
    lateinit var editions: EditionRepo

    @Mock
    lateinit var ai: AiService

    @Mock
    lateinit var quotaRepo: AiQuotaRepo

    private fun service(): EditionService {
        val config = AiConfig(
            provider = "ollama",
            baseUrl = "http://ollama:11434",
            model = "test-model",
            hourlyLimit = 30,
            dailyLimit = 100,
            maxInputChars = 8_000,
        )
        val quotas = AiQuotaService(quotaRepo)
        quotas.clock = Clock.fixed(AGENT_NOW, ZoneOffset.UTC)
        val out = EditionService(
            articles, affinity, folders, folderFeeds, editions, ai,
            quotas, SignalEnrichment(), config, null,
        )
        out.clock = Clock.fixed(AGENT_NOW, ZoneOffset.UTC)
        return out
    }

    private fun stubWindow(rows: List<ArticleListRow>, excerpts: Map<String, String> = emptyMap()) {
        whenever(articles.findAll(any<Specification<timesupapi.articles.ArticleEntity>>(), any<Pageable>()))
            .thenReturn(rows)
        whenever(articles.findExcerpts(any())).thenReturn(excerpts)
        whenever(affinity.findAllById(any<Iterable<timesupapi.feeds.AffinityId>>())).thenReturn(emptyList())
        whenever(folderFeeds.findByFeedIdIn(any<Collection<UUID>>())).thenReturn(emptyList())
    }

    private fun stubPersist() {
        whenever(editions.save(any<EditionEntity>())).thenAnswer { it.getArgument<EditionEntity>(0) }
        whenever(editions.findByUserId(any(), any<Sort>())).thenReturn(emptyList())
        whenever(editions.findTopByUserIdAndStatusOrderByCreatedAtDesc(any(), any())).thenReturn(null)
        doCallRealMethod().whenever(editions).deleteOld(any(), any())
    }

    private fun publishedSection(cited: Int = 1): PublishedSection = PublishedSection(
        title = "Lead",
        topic = "t",
        summary = "Sum.",
        cited = (1..cited).map { PublishedCitation("a$it", "t-a$it", "body $it") },
    )

    @Test
    fun frontPageSourcesReturnsRankedBundleWithoutAi() {
        val feed = UUID.randomUUID()
        stubWindow(
            listOf(
                agentArticle("a1", "story-1", feed, hoursAgo = 2),
                agentArticle("a2", "story-1", feed, hoursAgo = 1),
                agentArticle("b1", null, feed, hoursAgo = 3),
            ),
            excerpts = mapOf("a1" to "excerpt one", "a2" to "excerpt two", "b1" to "excerpt three"),
        )

        val sections = service().frontPageSources(AGENT_UID, 24, 12)

        assertEquals(2, sections.size)
        val titles = sections.map { it.title }.toSet()
        assertEquals(setOf("t-a2", "t-b1"), titles)
        val story = sections.single { it.id == "story-1" }
        assertEquals(listOf("a2", "a1"), story.articles.map { it.id })
        assertTrue(story.articles.all { it.excerpt.isNotEmpty() })
        assertEquals(AGENT_NOW.minus(Duration.ofHours(1)).toEpochMilli(), story.articles.first().publishedAt)
        verifyNoInteractions(ai, quotaRepo)
    }

    @Test
    fun frontPageSourcesRespectsSectionCount() {
        val feed = UUID.randomUUID()
        stubWindow(
            listOf(
                agentArticle("a1", "story-1", feed),
                agentArticle("b1", null, feed),
            ),
        )

        assertEquals(1, service().frontPageSources(AGENT_UID, 24, 1).size)
    }

    @Test
    fun publishEditionPersistsReadyBody() {
        stubPersist()

        val row = service().publishEdition(AGENT_UID, "mcp:desk", "Take.", listOf(publishedSection()))

        assertEquals(EDITION_READY, row.status)
        assertEquals("mcp:desk", row.model)
        assertEquals(row.windowStart, row.windowEnd)
        val body = ObjectMapper().readTree(row.body!!)
        assertEquals(1, body.path("sections").size())
        val section = body.path("sections").first()
        assertEquals("agent:s0", section.path("id").asText())
        assertEquals("Lead", section.path("title").asText())
        assertEquals("Sum.", section.path("summary").asText())
        assertEquals("a1", section.path("articleIds").first().asText())
        assertEquals("body 1", section.path("excerpts").first().path("text").asText())
        assertEquals("new", section.path("delta").asText())
        assertEquals("Take.", body.path("opinion").path("text").asText())
        assertEquals("mcp:desk", body.path("model").asText())
        assertEquals(AGENT_NOW.toEpochMilli(), body.path("generatedAt").asLong())
    }

    @Test
    fun publishEditionMarksRepeatedAgentSectionSteady() {
        val previous = EditionEntity(body = """{"sections":[{"id":"agent:s0"}]}""")
        whenever(editions.save(any<EditionEntity>())).thenAnswer { it.getArgument<EditionEntity>(0) }
        whenever(editions.findTopByUserIdAndStatusOrderByCreatedAtDesc(any(), any())).thenReturn(previous)
        whenever(editions.findByUserId(any(), any<Sort>())).thenReturn(emptyList())
        doCallRealMethod().whenever(editions).deleteOld(any(), any())

        val row = service().publishEdition(AGENT_UID, "mcp:desk", null, listOf(publishedSection()))

        val delta = ObjectMapper().readTree(row.body!!).path("sections").first().path("delta").asText()
        assertEquals("steady", delta)
    }

    @Test
    fun publishEditionFailsRowOnStoreError() {
        whenever(editions.save(any<EditionEntity>())).thenAnswer { it.getArgument<EditionEntity>(0) }
        whenever(editions.findTopByUserIdAndStatusOrderByCreatedAtDesc(any(), any()))
            .thenThrow(ApiException(HttpStatus.BAD_GATEWAY, "db down"))
        whenever(editions.findByUserId(any(), any<Sort>())).thenReturn(emptyList())
        doCallRealMethod().whenever(editions).deleteOld(any(), any())

        val err = assertThrows<ApiException> {
            service().publishEdition(AGENT_UID, "mcp:desk", null, listOf(publishedSection()))
        }
        assertEquals(HttpStatus.BAD_GATEWAY, err.status)
        verify(editions, times(2)).save(any<EditionEntity>())
    }

    @Test
    fun publishEditionRejectsEmptySections() {
        val err = assertThrows<ApiException> {
            service().publishEdition(AGENT_UID, "mcp:desk", null, emptyList())
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editions)
    }

    @Test
    fun publishEditionRejectsTooManySections() {
        val sections = (1..13).map { publishedSection() }
        val err = assertThrows<ApiException> {
            service().publishEdition(AGENT_UID, "mcp:desk", null, sections)
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editions)
    }

    @Test
    fun publishEditionRejectsBlankTitle() {
        val err = assertThrows<ApiException> {
            service().publishEdition(AGENT_UID, "mcp:desk", null, listOf(publishedSection().copy(title = "  ")))
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editions)
    }

    @Test
    fun publishEditionRejectsLongTitle() {
        val err = assertThrows<ApiException> {
            service().publishEdition(
                AGENT_UID,
                "mcp:desk",
                null,
                listOf(publishedSection().copy(title = "x".repeat(201))),
            )
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editions)
    }

    @Test
    fun publishEditionRejectsLongTopic() {
        val err = assertThrows<ApiException> {
            service().publishEdition(
                AGENT_UID,
                "mcp:desk",
                null,
                listOf(publishedSection().copy(topic = "x".repeat(201))),
            )
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editions)
    }

    @Test
    fun publishEditionSkipsBlankExcerpts() {
        stubPersist()
        val section = publishedSection().copy(cited = listOf(PublishedCitation("a1", "t-a1", "")))
        val row = service().publishEdition(AGENT_UID, "mcp:desk", null, listOf(section))
        val excerpts = ObjectMapper().readTree(row.body!!).path("sections").first().path("excerpts")
        assertEquals(0, excerpts.size())
    }

    @Test
    fun publishEditionRejectsLongSummary() {
        val err = assertThrows<ApiException> {
            service().publishEdition(
                AGENT_UID,
                "mcp:desk",
                null,
                listOf(publishedSection().copy(summary = "x".repeat(4001))),
            )
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editions)
    }

    @Test
    fun publishEditionRejectsLongOpinion() {
        val err = assertThrows<ApiException> {
            service().publishEdition(AGENT_UID, "mcp:desk", "x".repeat(4001), listOf(publishedSection()))
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editions)
    }

    @Test
    fun publishEditionRejectsPromptEchoOpinion() {
        val err = assertThrows<ApiException> {
            service().publishEdition(
                AGENT_UID,
                "mcp:desk",
                "- Write a brief editorial opinion based ONLY on the section summaries below.",
                listOf(publishedSection()),
            )
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editions)
    }

    @Test
    fun publishEditionRejectsEmptyCited() {
        val err = assertThrows<ApiException> {
            service().publishEdition(AGENT_UID, "mcp:desk", null, listOf(publishedSection(cited = 0)))
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editions)
    }

    @Test
    fun publishEditionRejectsTooManyCited() {
        val err = assertThrows<ApiException> {
            service().publishEdition(AGENT_UID, "mcp:desk", null, listOf(publishedSection(cited = 21)))
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editions)
    }

    @Test
    fun publishEditionUnexpectedFailureMarksRowFailed() {
        whenever(editions.save(any<EditionEntity>())).thenAnswer { it.getArgument<EditionEntity>(0) }
        whenever(editions.findTopByUserIdAndStatusOrderByCreatedAtDesc(any(), any()))
            .thenThrow(RuntimeException("db down"))
        whenever(editions.findByUserId(any(), any<Sort>())).thenReturn(emptyList())
        doCallRealMethod().whenever(editions).deleteOld(any(), any())

        val err = assertThrows<ApiException> {
            service().publishEdition(AGENT_UID, "mcp:desk", null, listOf(publishedSection()))
        }
        assertEquals(HttpStatus.INTERNAL_SERVER_ERROR, err.status)
    }
}
