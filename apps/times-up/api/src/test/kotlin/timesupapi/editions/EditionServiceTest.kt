package timesupapi.editions
import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.anyOrNull
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.doCallRealMethod
import org.mockito.kotlin.eq
import org.mockito.kotlin.never
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.data.domain.Pageable
import org.springframework.data.domain.Sort
import org.springframework.data.jpa.domain.Specification
import org.springframework.http.HttpStatus
import timesupapi.ai.AiConfig
import timesupapi.ai.AiQuotaEntity
import timesupapi.ai.AiQuotaRepo
import timesupapi.ai.AiQuotaService
import timesupapi.ai.AiService
import timesupapi.ai.DecisionBackend
import timesupapi.ai.UNTRUSTED_BEGIN
import timesupapi.ai.UNTRUSTED_END
import timesupapi.articles.ArticleListQuery
import timesupapi.articles.ArticleListRow
import timesupapi.editions.EDITION_READY
import timesupapi.feeds.AffinityRepo
import timesupapi.feeds.FolderEntity
import timesupapi.feeds.FolderFeedEntity
import timesupapi.feeds.FolderFeedRepo
import timesupapi.feeds.FolderRepo
import timesupapi.platform.ApiException
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import java.util.Optional
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private val SERVICE_NOW: Instant = Instant.parse("2026-09-13T12:00:00Z")
private val SERVICE_UID: UUID = UUID.fromString("22222222-2222-2222-2222-222222222222")

private fun serviceArticle(
    id: String,
    norm: String?,
    feed: UUID,
    hoursAgo: Long = 1,
    title: String = "t-$id",
): ArticleListRow {
    val at = SERVICE_NOW.minus(Duration.ofHours(hoursAgo))
    return ArticleListRow(
        id = id,
        feedId = feed,
        guid = "g-$id",
        title = title,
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

@ExtendWith(MockitoExtension::class)
class EditionServiceTest {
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

    private fun service(
        enrichment: EditionEnrichment = SignalEnrichment(),
        decisionBackend: DecisionBackend? = null,
        decisionKey: String = "",
        provider: String = "ollama",
    ): EditionService {
        val config = AiConfig(
            provider = provider,
            baseUrl = "http://ollama:11434",
            model = "test-model",
            hourlyLimit = 30,
            dailyLimit = 100,
            maxInputChars = 8_000,
            decisionApiKey = decisionKey,
        )
        val quotas = AiQuotaService(quotaRepo)
        quotas.clock = Clock.fixed(SERVICE_NOW, ZoneOffset.UTC)
        val out = EditionService(
            articles, affinity, folders, folderFeeds, editions, ai,
            quotas, enrichment, config, decisionBackend,
        )
        out.clock = Clock.fixed(SERVICE_NOW, ZoneOffset.UTC)
        return out
    }

    private fun stubQuota() {
        whenever(quotaRepo.findById(any())).thenReturn(Optional.empty())
        whenever(quotaRepo.saveAndFlush(any<AiQuotaEntity>())).thenAnswer { it.getArgument(0) }
    }

    private fun stubWindow(
        rows: List<ArticleListRow>,
        links: List<FolderFeedEntity> = emptyList(),
        folderRows: List<FolderEntity> = emptyList(),
        excerpts: Map<String, String> = emptyMap(),
    ) {
        whenever(articles.findAll(any<Specification<timesupapi.articles.ArticleEntity>>(), any<Pageable>()))
            .thenReturn(rows)
        whenever(articles.findExcerpts(any())).thenReturn(excerpts)
        whenever(affinity.findAllById(any<Iterable<timesupapi.feeds.AffinityId>>())).thenReturn(emptyList())
        whenever(folderFeeds.findByFeedIdIn(any<Collection<UUID>>())).thenReturn(links)
        whenever(editions.save(any<EditionEntity>())).thenAnswer { it.getArgument<EditionEntity>(0) }
        whenever(editions.findByUserId(any(), any<Sort>())).thenReturn(emptyList())
        whenever(editions.findTopByUserIdAndStatusOrderByCreatedAtDesc(any(), any())).thenReturn(null)
        doCallRealMethod().whenever(editions).deleteOld(any(), any())
        if (links.isNotEmpty()) {
            whenever(folders.findByUserIdAndIdIn(any(), any<Collection<UUID>>())).thenReturn(folderRows)
        }
    }

    private fun stubAi(responses: Map<String, String> = emptyMap(), failTitles: Set<String> = emptySet()) {
        whenever(ai.summarize(any(), anyOrNull(), any(), any(), any())).thenAnswer { inv ->
            val title = inv.getArgument<String?>(1) ?: ""
            if (title in failTitles) throw ApiException(HttpStatus.BAD_GATEWAY, "server AI failed")
            responses[title] ?: "summary for $title"
        }
    }

    private fun bodyOf(row: EditionEntity) = ObjectMapper().readTree(row.body!!)

    private fun citedIds(body: com.fasterxml.jackson.databind.JsonNode): Set<String> =
        body.path("sections").flatMap { section ->
            section.path("excerpts").map { it.path("articleId").asText() }
        }.toSet()

    @Test
    fun buildsReadyEditionWithSectionsAndOpinion() {
        val feed = UUID.randomUUID()
        stubQuota()
        stubWindow(
            listOf(
                serviceArticle("a1", "story-1", feed, hoursAgo = 2),
                serviceArticle("a2", "story-1", feed, hoursAgo = 1),
                serviceArticle("b1", null, feed, hoursAgo = 3),
            ),
            excerpts = mapOf("a1" to "excerpt one", "a2" to "excerpt two", "b1" to "excerpt three"),
        )
        stubAi(mapOf("Editorial opinion" to "Opinion: a quiet day."))

        val row = service().buildEdition(SERVICE_UID, 24, 12)

        assertEquals(EDITION_READY, row.status)
        assertEquals("test-model", row.model)
        val body = bodyOf(row)
        assertEquals(2, body.path("sections").size())
        assertEquals("Opinion: a quiet day.", body.path("opinion").path("text").asText())
        assertEquals(SERVICE_NOW.toEpochMilli(), body.path("generatedAt").asLong())
        assertEquals("test-model", body.path("model").asText())
        val titles = body.path("sections").map { it.path("title").asText() }.toSet()
        assertEquals(setOf("t-a2", "t-b1"), titles)
        assertEquals(setOf("a1", "a2", "b1"), citedIds(body))
        assertTrue(body.path("sections").first().path("excerpts").first().path("text").asText().startsWith("excerpt"))
    }

    @Test
    fun `stores K1 server-side tiers with link parity`() {
        val feed = UUID.randomUUID()
        stubQuota()
        stubWindow(
            listOf(
                serviceArticle("a1", "story-1", feed, hoursAgo = 2),
                serviceArticle("a2", "story-1", feed, hoursAgo = 1),
                serviceArticle("b1", null, feed, hoursAgo = 3),
            ),
            excerpts = mapOf("a1" to "excerpt one", "a2" to "excerpt two", "b1" to "excerpt three"),
        )
        stubAi()

        val body = bodyOf(service().buildEdition(SERVICE_UID, 24, 12))

        val tiers = body.path("tiers")
        assertTrue(tiers.isObject)
        assertEquals(2, tiers.path("deep").size())
        assertTrue(tiers.path("minute").size() <= 5)
        assertTierParity(tiers)
    }

    private fun assertTierParity(tiers: com.fasterxml.jackson.databind.JsonNode) {
        fun ids(node: com.fasterxml.jackson.databind.JsonNode) =
            node.flatMap { s -> s.path("items").map { it.path("articleId").asText() } }.toSet()
        val minute = ids(tiers.path("minute"))
        val five = ids(tiers.path("five"))
        val deep = ids(tiers.path("deep"))
        assertTrue(minute.all { it in five && it in deep }, "minute links are a subset of deeper tiers")
        assertTrue(five.all { it in deep }, "five-minute links are a subset of the deep tier")
    }

    @Test
    fun `stores Jev-scored five-tier excerpts and minute picks`() {
        val feed = UUID.randomUUID()
        stubQuota()
        stubWindow(
            listOf(
                serviceArticle("a1", "story-1", feed, hoursAgo = 1),
                serviceArticle("a2", "story-1", feed, hoursAgo = 2),
                serviceArticle("a3", "story-1", feed, hoursAgo = 3),
            ),
            excerpts = mapOf("a1" to "first", "a2" to "second", "a3" to "third"),
        )
        stubAi()
        val config = AiConfig(decisionApiKey = "test-key")
        val backend = DecisionBackend(config, keyScorePoster())
        val body =
            bodyOf(service(decisionBackend = backend, decisionKey = "test-key").buildEdition(SERVICE_UID, 24, 12))
        val five = body.path("tiers").path("five")[0].path("items")
        assertEquals(listOf("a1", "a3", "a2"), five.map { it.path("articleId").asText() })
        assertEquals(0.9, five[0].path("score").asDouble())
        val minute = body.path("tiers").path("minute")[0].path("items")
        assertEquals(listOf("a1", "a3"), minute.map { it.path("articleId").asText() })
    }

    private fun keyScorePoster() = object : timesupapi.ai.HttpPoster {
        override fun get(url: String, headers: Map<String, String>, timeoutMs: Long) = timesupapi.ai.HttpResult(200, "")
        override fun post(url: String, headers: Map<String, String>, body: String, timeoutMs: Long) =
            timesupapi.ai.HttpResult(
                200,
                """{"answers":{"key_0":{"noul":0.9},"key_1":{"noul":0.1},"key_2":{"noul":0.7}}}""",
            )
        override fun delete(url: String, headers: Map<String, String>, timeoutMs: Long) =
            timesupapi.ai.HttpResult(200, "")
    }

    @Test
    fun buildStampsOwnerAndPrunesOnlyTheirs() {
        stubQuota()
        stubWindow(listOf(serviceArticle("a1", "story-1", UUID.randomUUID())))
        stubAi()

        val row = service().buildEdition(SERVICE_UID, 24, 12)

        assertEquals(SERVICE_UID, row.userId)
        verify(editions).deleteOld(eq(SERVICE_UID), eq(7))
    }

    @Test
    fun sectionCountCapsPublishedSections() {
        stubQuota()
        stubWindow(
            listOf(
                serviceArticle("a1", "story-1", UUID.randomUUID()),
                serviceArticle("b1", "story-2", UUID.randomUUID()),
            ),
        )
        stubAi()

        val row = service().buildEdition(SERVICE_UID, 24, 1)

        assertEquals(1, bodyOf(row).path("sections").size())
    }

    @Test
    fun excerptsAreLoadedOnlyForCitedSections() {
        val feed = UUID.randomUUID()
        val rows = (1..20).map { serviceArticle("a$it", "story-$it", feed) }
        stubQuota()
        stubWindow(rows, excerpts = mapOf("a1" to "cited excerpt"))
        stubAi()

        service().buildEdition(SERVICE_UID, 24, 3)

        val cited = argumentCaptor<Collection<String>>()
        verify(articles).findExcerpts(cited.capture())
        assertEquals(3, cited.firstValue.size)
        assertTrue("a1" in cited.firstValue)
    }

    @Test
    fun consumesQuotaExactlyOnce() {
        stubQuota()
        stubWindow(listOf(serviceArticle("a1", "story-1", UUID.randomUUID())))
        stubAi()

        service().buildEdition(SERVICE_UID, 24, 12)

        verify(quotaRepo, times(1)).saveAndFlush(any<AiQuotaEntity>())
    }

    @Test
    fun failedClusterContinuesWithNullSummary() {
        val feed = UUID.randomUUID()
        stubQuota()
        stubWindow(
            listOf(
                serviceArticle("a1", "story-1", feed, title = "Alpha"),
                serviceArticle("b1", "story-2", feed, title = "Beta"),
            ),
        )
        stubAi(failTitles = setOf("Alpha"))

        val row = service().buildEdition(SERVICE_UID, 24, 12)

        assertEquals(EDITION_READY, row.status)
        val body = bodyOf(row)
        val byTitle = body.path("sections").associate { it.path("title").asText() to it }
        assertTrue(byTitle["Alpha"]!!.path("summary").isNull)
        assertEquals("summary for Beta", byTitle["Beta"]!!.path("summary").asText())
    }

    @Test
    fun folderTitleBecomesProvisionalTopic() {
        val feedA = UUID.randomUUID()
        val feedB = UUID.randomUUID()
        val folder = UUID.randomUUID()
        stubQuota()
        stubWindow(
            listOf(
                serviceArticle("a1", "story-1", feedA),
                serviceArticle("a2", "story-1", feedB),
            ),
            links = listOf(FolderFeedEntity(folder, feedA), FolderFeedEntity(folder, feedB)),
            folderRows = listOf(FolderEntity(id = folder, userId = SERVICE_UID, title = "Tech")),
        )
        stubAi()

        val row = service().buildEdition(SERVICE_UID, 24, 12)

        assertEquals("Tech", bodyOf(row).path("sections")[0].path("topic").asText())
    }

    @Test
    fun enrichmentTopicWinsOverFolderVote() {
        stubQuota()
        stubWindow(listOf(serviceArticle("a1", "story-1", UUID.randomUUID())))
        stubAi()
        val enriched = object : EditionEnrichment {
            override fun topic(clusterTitles: List<String>): String? = "Enriched"
            override fun mergeJudgment(aTitles: List<String>, bTitles: List<String>): Boolean = false
            override fun verifyClaims(
                clusterId: String,
                claims: List<String>,
                evidence: List<String>,
            ): Map<String, Boolean> = emptyMap()
        }

        val row = service(enriched).buildEdition(SERVICE_UID, 24, 12)

        assertEquals("Enriched", bodyOf(row).path("sections")[0].path("topic").asText())
    }

    @Test
    fun `decision provider stores no opinion instead of the prompt`() {
        stubQuota()
        stubWindow(listOf(serviceArticle("a1", "story-1", UUID.randomUUID())))
        stubAi()

        val row = service(provider = "decision").buildEdition(SERVICE_UID, 24, 12)

        assertEquals(EDITION_READY, row.status)
        assertTrue(bodyOf(row).path("opinion").isNull, "no opinion is invented by an extractive backend")
        verify(ai, never()).summarize(any(), eq(EDITION_OPINION_TITLE), any(), any(), any())
    }

    @Test
    fun `prompt echo is not stored as an opinion`() {
        stubQuota()
        stubWindow(listOf(serviceArticle("a1", "story-1", UUID.randomUUID())))
        stubAi(
            mapOf(
                EDITION_OPINION_TITLE to
                    "- Write a brief editorial opinion based ONLY on the section summaries below.\n" +
                    "- Begin your response with the label 'Opinion:'.",
            ),
        )

        val row = service().buildEdition(SERVICE_UID, 24, 12)

        assertEquals(EDITION_READY, row.status)
        assertTrue(bodyOf(row).path("opinion").isNull, "the prompt is never persisted")
    }

    @Test
    fun `opinion prompt frames summaries but keeps the instruction outside`() {
        stubQuota()
        stubWindow(listOf(serviceArticle("a1", "story-1", UUID.randomUUID())))
        stubAi(mapOf(EDITION_OPINION_TITLE to "Opinion: framed."))

        service().buildEdition(SERVICE_UID, 24, 12)

        val captor = argumentCaptor<String>()
        verify(ai).summarize(any(), eq(EDITION_OPINION_TITLE), captor.capture(), any(), any())
        val prompt = captor.firstValue
        assertTrue(
            prompt.indexOf("Write a brief editorial opinion") < prompt.indexOf(UNTRUSTED_BEGIN),
            prompt,
        )
        assertTrue(prompt.contains(UNTRUSTED_END), prompt)
    }

    @Test
    fun opinionIsStoredLabeled() {
        stubQuota()
        stubWindow(listOf(serviceArticle("a1", "story-1", UUID.randomUUID())))
        stubAi(mapOf("Editorial opinion" to "Opinion: markets rallied."))

        val row = service().buildEdition(SERVICE_UID, 24, 12)

        val opinion = bodyOf(row).path("opinion").path("text").asText()
        assertTrue(opinion.startsWith("Opinion:"), "opinion carries its label")
    }

    @Test
    @org.mockito.junit.jupiter.MockitoSettings(strictness = org.mockito.quality.Strictness.LENIENT)
    fun buildMarksDeltaWhenPreviousEditionExists() {
        stubQuota()
        stubWindow(listOf(serviceArticle("a1", "story-1", UUID.randomUUID())))
        whenever(editions.findTopByUserIdAndStatusOrderByCreatedAtDesc(any(), any())).thenReturn(
            EditionEntity(
                windowStart = SERVICE_NOW,
                windowEnd = SERVICE_NOW,
                status = EDITION_READY,
                userId = SERVICE_UID,
                body = """{"sections":[{"id":"story-1","title":"old"}]}""",
            ),
        )
        stubAi()
        val row = service().buildEdition(SERVICE_UID, 24, 12)
        assertEquals(EDITION_READY, row.status)
    }
}
