package timesupapi.mcp

import com.fasterxml.jackson.databind.ObjectMapper
import io.modelcontextprotocol.modern.McpSchema.CallToolOutcome
import io.modelcontextprotocol.modern.McpSchema.CallToolResult
import io.modelcontextprotocol.modern.McpSchema.ElicitResult
import io.modelcontextprotocol.modern.McpSchema.InputRequiredResult
import io.modelcontextprotocol.modern.McpSchema.TextContent
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.check
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import org.springframework.ai.mcp.annotation.context.McpModernRequestContext
import org.springframework.http.HttpStatus
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleListQuery
import timesupapi.articles.ArticleRepo
import timesupapi.clusters.TopicClusterEntity
import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import timesupapi.clusters.TopicClusterService
import timesupapi.editions.EditionEntity
import timesupapi.editions.EditionRepo
import timesupapi.editions.EditionSectionScoresJson
import timesupapi.editions.EditionService
import timesupapi.editions.FrontPageArticle
import timesupapi.editions.FrontPageSection
import timesupapi.editions.PublishedSection
import timesupapi.entities.DossierJson
import timesupapi.entities.EntityService
import timesupapi.feeds.SubscriptionRepo
import timesupapi.platform.ApiException
import timesupapi.provenance.ArticleProvenanceJson
import timesupapi.provenance.EvidenceJson
import timesupapi.provenance.LinkedEntityJson
import timesupapi.provenance.ProvenanceService
import timesupapi.provenance.SourceRowJson
import java.time.Instant
import java.util.Optional
import java.util.UUID

private val GRAPH_UID: UUID = UUID.fromString("11111111-1111-1111-1111-111111111111")
private val OTHER_UID: UUID = UUID.fromString("22222222-2222-2222-2222-222222222222")
private val FEED_ID: UUID = UUID.fromString("33333333-3333-3333-3333-333333333333")
private val EDITION_ID: UUID = UUID.fromString("44444444-4444-4444-4444-444444444444")
private const val SECTION_JSON = """[{"title":"Lead","topic":"t","summary":"s","articleIds":["a1"]},""" +
    """{"title":"Second","articleIds":["a1"]}]"""

/** MODERN graph tools serve REST-layer shapes with the caller's identity (issue #286). */
class McpServerGraphToolsTest {
    private val principals: McpPrincipalService = mock()
    private val clusterService: TopicClusterService = mock()
    private val clusterRepo: TopicClusterRepo = mock()
    private val memberRows: TopicClusterMemberRepo = mock()
    private val subs: SubscriptionRepo = mock()
    private val articles: ArticleRepo = mock()
    private val provenanceService: ProvenanceService = mock()
    private val entityService: EntityService = mock()
    private val editionRepo: EditionRepo = mock()
    private val editionService: EditionService = mock()
    private val listQuery: ArticleListQuery = mock()
    private val tools = McpServerGraphTools(
        principals, ObjectMapper(), clusterService, clusterRepo, memberRows,
        subs, articles, provenanceService, entityService, editionRepo, editionService, listQuery,
    )
    private val allowed = McpPrincipal(GRAPH_UID, "desk", true)
    private val readOnly = McpPrincipal(GRAPH_UID, "desk", false)
    private val plain: McpModernRequestContext = mock()

    @Test
    fun listClustersUsesDefaultLimit() {
        whenever(principals.current()).thenReturn(readOnly)
        whenever(clusterService.top(any())).thenReturn(listOf(cluster()))
        assertTrue(textOf(tools.listClusters(null)).contains("Elections"))
        verify(clusterService).top(eq(20))
    }

    @Test
    fun listClustersCoercesLimit() {
        whenever(principals.current()).thenReturn(readOnly)
        whenever(clusterService.top(any())).thenReturn(emptyList())
        tools.listClusters(500)
        verify(clusterService).top(eq(50))
    }

    @Test
    fun getClusterResolvesAliasAndScopesRows() {
        whenever(principals.current()).thenReturn(readOnly)
        whenever(clusterService.resolve("alias")).thenReturn("c1")
        whenever(clusterRepo.findById("c1")).thenReturn(Optional.of(cluster()))
        whenever(subs.findFeedIdsByUserId(GRAPH_UID)).thenReturn(listOf(FEED_ID))
        val row = memberRow()
        whenever(memberRows.findMemberRows(any(), any(), any())).thenReturn(listOf(row))
        val text = textOf(tools.getCluster("alias", 5))
        assertTrue(text.contains("Elections"))
        assertTrue(text.contains("A story"))
        verify(memberRows).findMemberRows(
            eq("c1"),
            eq(listOf(FEED_ID)),
            check { assertEquals(5, it.pageSize) },
        )
    }

    @Test
    fun getClusterMissingIsNotFound() {
        whenever(principals.current()).thenReturn(readOnly)
        whenever(clusterService.resolve("missing")).thenReturn("missing")
        whenever(clusterRepo.findById("missing")).thenReturn(Optional.empty())
        val err = assertThrows<ApiException> { tools.getCluster("missing", null) }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun storyCoverageMissingArticleIsNotFound() {
        whenever(principals.current()).thenReturn(readOnly)
        whenever(articles.findById("nope")).thenReturn(Optional.empty())
        val err = assertThrows<ApiException> { tools.storyCoverage("nope") }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun storyCoverageUnownedArticleIsNotFound() {
        whenever(principals.current()).thenReturn(readOnly)
        whenever(articles.findById("a1")).thenReturn(Optional.of(article()))
        whenever(subs.existsByUserIdAndFeedId(GRAPH_UID, FEED_ID)).thenReturn(false)
        val err = assertThrows<ApiException> { tools.storyCoverage("a1") }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun storyCoverageHappyPath() {
        whenever(principals.current()).thenReturn(readOnly)
        whenever(articles.findById("a1")).thenReturn(Optional.of(article()))
        whenever(subs.existsByUserIdAndFeedId(GRAPH_UID, FEED_ID)).thenReturn(true)
        whenever(subs.findFeedIdsByUserId(GRAPH_UID)).thenReturn(listOf(FEED_ID))
        whenever(provenanceService.load(any(), any())).thenReturn(provenance())
        whenever(clusterService.forArticle("a1")).thenReturn(cluster())
        val text = textOf(tools.storyCoverage("a1"))
        assertTrue(text.contains("A story"))
        assertTrue(text.contains("https://example.com/a1"))
        assertTrue(text.contains("c1"))
        assertTrue(text.contains("verbatim"))
        assertTrue(text.contains("42"))
        assertTrue(text.contains("author:x"))
        assertTrue(text.contains("Other feed"))
    }

    @Test
    fun entityDossierDelegates() {
        whenever(principals.current()).thenReturn(readOnly)
        whenever(entityService.dossier(any(), any())).thenReturn(dossier())
        assertTrue(textOf(tools.entityDossier("author:x")).contains("author:x"))
        verify(entityService).dossier(eq(GRAPH_UID), eq("author:x"))
    }

    @Test
    fun listEditionsUsesDefaultLimit() {
        whenever(principals.current()).thenReturn(readOnly)
        whenever(editionRepo.findByUserId(any(), any())).thenReturn(listOf(edition()))
        val text = textOf(tools.listEditions(null))
        assertTrue(text.contains("ready"))
        verify(editionRepo).findByUserId(eq(GRAPH_UID), any())
    }

    @Test
    fun getEditionOtherUserIsNotFound() {
        whenever(principals.current()).thenReturn(readOnly)
        whenever(editionRepo.findById(EDITION_ID)).thenReturn(Optional.of(edition(OTHER_UID)))
        val err = assertThrows<ApiException> { tools.getEdition(EDITION_ID.toString()) }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun getEditionBadIdIsBadRequest() {
        whenever(principals.current()).thenReturn(readOnly)
        val err = assertThrows<ApiException> { tools.getEdition("nope") }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    @Test
    fun getEditionHappyPath() {
        whenever(principals.current()).thenReturn(readOnly)
        whenever(editionRepo.findById(EDITION_ID)).thenReturn(Optional.of(edition(GRAPH_UID)))
        assertTrue(textOf(tools.getEdition(EDITION_ID.toString())).contains("ready"))
    }

    @Test
    fun composeWithoutConsentIsForbidden() {
        whenever(principals.current()).thenReturn(readOnly)
        val err = assertThrows<ApiException> {
            tools.composeNewspaper(plain, null, null, "compose_newspaper")
        }
        assertEquals(HttpStatus.FORBIDDEN, err.status)
        verifyNoInteractions(editionService)
    }

    @Test
    fun composeWithoutConfirmAsksForApproval() {
        whenever(principals.current()).thenReturn(allowed)
        val outcome = tools.composeNewspaper(plain, null, null, null)
        assertTrue(outcome is InputRequiredResult)
        verifyNoInteractions(editionService)
    }

    @Test
    fun composeWithConfirmExecutes() {
        whenever(principals.current()).thenReturn(allowed)
        whenever(editionService.buildEdition(any(), any(), any())).thenReturn(edition(GRAPH_UID))
        val text = textOf(tools.composeNewspaper(plain, 24, 12, "compose_newspaper"))
        assertTrue(text.contains("ready"))
        verify(editionService).buildEdition(eq(GRAPH_UID), eq(24L), eq(12))
    }

    @Test
    fun composeAcceptedElicitationExecutes() {
        whenever(principals.current()).thenReturn(allowed)
        whenever(editionService.buildEdition(any(), any(), any())).thenReturn(edition(GRAPH_UID))
        val context: McpModernRequestContext = mock()
        whenever(context.inputResponse("confirm", ElicitResult::class.java))
            .thenReturn(ElicitResult.accept(mapOf<String, Any>("confirm" to true)))
        assertTrue(textOf(tools.composeNewspaper(context, 24, 12, "typo")).contains("ready"))
    }

    @Test
    fun composeOutOfRangeWindowHoursIsBadRequest() {
        whenever(principals.current()).thenReturn(allowed)
        val err = assertThrows<ApiException> {
            tools.composeNewspaper(plain, 1000, null, "compose_newspaper")
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editionService)
    }

    @Test
    fun composeOutOfRangeSectionCountIsBadRequest() {
        whenever(principals.current()).thenReturn(allowed)
        val err = assertThrows<ApiException> {
            tools.composeNewspaper(plain, null, 0, "compose_newspaper")
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editionService)
    }

    private fun cluster(): TopicClusterEntity = TopicClusterEntity(
        id = "c1",
        label = "Elections",
        memberCount = 3,
        growthRate = 1.5,
        firstSeen = Instant.ofEpochMilli(1000),
        lastSeen = Instant.ofEpochMilli(2000),
        updatedAt = Instant.ofEpochMilli(2000),
    )

    private fun memberRow(): TopicClusterMemberRepo.MemberRow {
        val row: TopicClusterMemberRepo.MemberRow = mock()
        whenever(row.id).thenReturn("a1")
        whenever(row.title).thenReturn("A story")
        whenever(row.feedId).thenReturn(FEED_ID)
        whenever(row.publishedAt).thenReturn(Instant.ofEpochMilli(1500))
        return row
    }

    private fun article(): ArticleEntity = ArticleEntity(
        id = "a1",
        feedId = FEED_ID,
        title = "A story",
        link = "https://example.com/a1",
    )

    private fun provenanceSource(feedTitle: String, articleId: String): SourceRowJson = SourceRowJson(
        articleId = articleId,
        feedId = FEED_ID.toString(),
        feedTitle = feedTitle,
        sourceKind = null,
        connectorId = null,
        connectorVersion = null,
        fetchMode = null,
        canonicalUrl = null,
        sourceUrl = null,
        fetchedAt = 1000L,
    )

    private fun provenance(): ArticleProvenanceJson = ArticleProvenanceJson(
        articleId = "a1",
        source = provenanceSource("Home feed", "a1"),
        quotes = listOf(EvidenceJson("e1", "a1", "quote", "verbatim")),
        figures = listOf(EvidenceJson("e2", "a1", "figure", "42")),
        entities = listOf(LinkedEntityJson("author:x", "author", "x")),
        otherSources = listOf(provenanceSource("Other feed", "a2")),
    )

    private fun dossier(): DossierJson = DossierJson(
        key = "author:x",
        kind = "author",
        label = "x",
        mentionCount = 2,
        sourceCount = 1,
        firstSeen = 1000L,
        lastSeen = 2000L,
        muted = false,
        keyStories = emptyList(),
        recentMentions = emptyList(),
        mentionsByMonth = emptyList(),
        related = emptyList(),
        openQuestions = emptyList(),
    )

    @Test
    fun newspaperSourcesDelegates() {
        whenever(principals.current()).thenReturn(readOnly)
        whenever(editionService.frontPageSources(any(), any(), any())).thenReturn(listOf(frontPageSection()))
        val text = textOf(tools.newspaperSources(null, null))
        assertTrue(text.contains("Lead"))
        assertTrue(text.contains("\"windowHours\":24"))
        verify(editionService).frontPageSources(eq(GRAPH_UID), eq(24L), eq(12))
    }

    @Test
    fun newspaperSourcesOutOfRangeWindowHoursIsBadRequest() {
        whenever(principals.current()).thenReturn(readOnly)
        val err = assertThrows<ApiException> { tools.newspaperSources(1000, null) }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editionService)
    }

    @Test
    fun newspaperSourcesOutOfRangeSectionCountIsBadRequest() {
        whenever(principals.current()).thenReturn(readOnly)
        val err = assertThrows<ApiException> { tools.newspaperSources(null, 0) }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editionService)
    }

    @Test
    fun publishWithoutConsentIsForbidden() {
        whenever(principals.current()).thenReturn(readOnly)
        val err = assertThrows<ApiException> {
            tools.publishNewspaper(plain, SECTION_JSON, null, "publish_newspaper")
        }
        assertEquals(HttpStatus.FORBIDDEN, err.status)
        verifyNoInteractions(editionService)
    }

    @Test
    fun publishWithoutConfirmAsksForApproval() {
        whenever(principals.current()).thenReturn(allowed)
        val outcome = tools.publishNewspaper(plain, SECTION_JSON, null, null)
        assertTrue(outcome is InputRequiredResult)
        verifyNoInteractions(editionService)
    }

    @Test
    fun publishWithConfirmExecutes() {
        whenever(principals.current()).thenReturn(allowed)
        whenever(articles.findAllById(any<Collection<String>>())).thenReturn(listOf(article()))
        whenever(subs.existsByUserIdAndFeedId(GRAPH_UID, FEED_ID)).thenReturn(true)
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a1" to "<p>body one</p>"))
        whenever(editionService.publishEdition(any(), any(), any(), any())).thenReturn(edition(GRAPH_UID))
        val text = textOf(tools.publishNewspaper(plain, SECTION_JSON, "Daily take", "publish_newspaper"))
        assertTrue(text.contains("ready"))
        assertTrue(text.contains("test"))
        val sections = argumentCaptor<List<PublishedSection>>()
        verify(editionService).publishEdition(eq(GRAPH_UID), eq("mcp:desk"), eq("Daily take"), sections.capture())
        val published = sections.firstValue
        assertEquals(2, published.size)
        assertEquals("Lead", published.first().title)
        assertEquals(listOf("a1"), published.first().cited.map { it.articleId })
        assertEquals("A story", published.first().cited.single().articleTitle)
        assertEquals("body one", published.first().cited.single().excerpt)
        assertEquals("Second", published.last().title)
    }

    @Test
    fun publishUnknownArticleIsBadRequest() {
        whenever(principals.current()).thenReturn(allowed)
        whenever(articles.findAllById(any<Collection<String>>())).thenReturn(emptyList())
        val err = assertThrows<ApiException> {
            tools.publishNewspaper(plain, SECTION_JSON, null, "publish_newspaper")
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        assertEquals("article not available: a1", err.message)
        verifyNoInteractions(editionService)
    }

    @Test
    fun publishUnownedArticleIsBadRequest() {
        whenever(principals.current()).thenReturn(allowed)
        whenever(articles.findAllById(any<Collection<String>>())).thenReturn(listOf(article()))
        whenever(subs.existsByUserIdAndFeedId(GRAPH_UID, FEED_ID)).thenReturn(false)
        val err = assertThrows<ApiException> {
            tools.publishNewspaper(plain, SECTION_JSON, null, "publish_newspaper")
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        assertEquals("article not available: a1", err.message)
        verifyNoInteractions(editionService)
    }

    @Test
    fun publishDuplicateCitedIdsCollapse() {
        whenever(principals.current()).thenReturn(allowed)
        whenever(articles.findAllById(any<Collection<String>>())).thenReturn(listOf(article()))
        whenever(subs.existsByUserIdAndFeedId(GRAPH_UID, FEED_ID)).thenReturn(true)
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a1" to "body one"))
        whenever(editionService.publishEdition(any(), any(), any(), any())).thenReturn(edition(GRAPH_UID))
        val dupJson = """[{"title":"Lead","articleIds":["a1","a1"]}]"""
        tools.publishNewspaper(plain, dupJson, "Take", "publish_newspaper")
        val sections = argumentCaptor<List<PublishedSection>>()
        verify(editionService).publishEdition(eq(GRAPH_UID), eq("mcp:desk"), eq("Take"), sections.capture())
        assertEquals(listOf("a1"), sections.firstValue.single().cited.map { it.articleId })
    }

    @Test
    fun publishSectionFieldTypeBranches() {
        whenever(principals.current()).thenReturn(allowed)
        whenever(articles.findAllById(any<Collection<String>>())).thenReturn(listOf(article()))
        whenever(subs.existsByUserIdAndFeedId(GRAPH_UID, FEED_ID)).thenReturn(true)
        whenever(listQuery.findExcerpts(any())).thenReturn(mapOf("a1" to "body one"))
        whenever(editionService.publishEdition(any(), any(), any(), any())).thenReturn(edition(GRAPH_UID))
        // Non-textual title/topic/summary and non-array articleIds degrade to
        // empty/null/empty rather than failing; numeric ids are dropped.
        val weird = """[{"title":42,"topic":true,"summary":null,"articleIds":"a1"},""" +
            """{"title":"T","articleIds":["a1",7,null]}]"""
        tools.publishNewspaper(plain, weird, "Take", "publish_newspaper")
        val sections = argumentCaptor<List<PublishedSection>>()
        verify(editionService).publishEdition(eq(GRAPH_UID), eq("mcp:desk"), eq("Take"), sections.capture())
        val published = sections.firstValue
        assertEquals("", published.first().title)
        assertEquals(listOf("a1"), published.last().cited.map { it.articleId })
    }

    @Test
    fun publishMalformedSectionsIsBadRequest() {
        whenever(principals.current()).thenReturn(allowed)
        val err = assertThrows<ApiException> {
            tools.publishNewspaper(plain, "nope{", null, "publish_newspaper")
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editionService)
    }

    @Test
    fun publishNonArraySectionsIsBadRequest() {
        whenever(principals.current()).thenReturn(allowed)
        val err = assertThrows<ApiException> {
            tools.publishNewspaper(plain, "{}", null, "publish_newspaper")
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verifyNoInteractions(editionService)
    }

    private fun frontPageSection(): FrontPageSection = FrontPageSection(
        id = "story-1",
        topic = "t",
        title = "Lead",
        scores = EditionSectionScoresJson(0.5, 0.5, 0.5, 0.5),
        articles = listOf(
            FrontPageArticle("a1", "A story", null, null, 1500L, "body one"),
        ),
    )

    private fun edition(owner: UUID = GRAPH_UID): EditionEntity = EditionEntity(
        id = EDITION_ID,
        status = "ready",
        userId = owner,
        createdAt = Instant.ofEpochMilli(2000),
        model = "test",
    )

    private fun textOf(outcome: CallToolOutcome): String {
        assertTrue(outcome is CallToolResult)
        val content = (outcome as CallToolResult).content().single()
        return (content as TextContent).text()
    }
}
