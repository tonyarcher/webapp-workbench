package timesupapi.mcp

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import io.modelcontextprotocol.modern.McpSchema.CallToolOutcome
import org.springframework.ai.mcp.annotation.McpTool
import org.springframework.ai.mcp.annotation.McpToolParam
import org.springframework.ai.mcp.annotation.context.McpModernRequestContext
import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Sort
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Component
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleListQuery
import timesupapi.articles.ArticleRepo
import timesupapi.clusters.TopicClusterEntity
import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import timesupapi.clusters.TopicClusterService
import timesupapi.editions.EDITION_DEFAULT_WINDOW_HOURS
import timesupapi.editions.EDITION_EXCERPT_CHARS
import timesupapi.editions.EDITION_MAX_SECTIONS
import timesupapi.editions.EditionEntity
import timesupapi.editions.EditionRepo
import timesupapi.editions.EditionService
import timesupapi.editions.PublishedCitation
import timesupapi.editions.PublishedSection
import timesupapi.editions.plainExcerpt
import timesupapi.editions.toDetail
import timesupapi.editions.toMeta
import timesupapi.entities.EntityService
import timesupapi.feeds.SubscriptionRepo
import timesupapi.platform.ApiException
import timesupapi.provenance.ProvenanceService
import java.util.UUID

/**
 * Spring AI MODERN transport over the source-graph and newspaper slices (issue #286).
 *
 * Primary flow: `newspaper_sources` serves the ranked bundle, the client
 * composes sections from it, and `publish_newspaper` persists the
 * agent-composed paper in the same Edition shape the web client renders.
 * `compose_newspaper` is the server-side alternative: it builds the paper
 * in one 1-2 min call and consumes AI quota. Read tools serve the same
 * shapes as the REST layer. Write tools keep the consented confirm gate:
 * without `mcp_writes` the call answers 403, and a missing or wrong
 * `confirm` answers with an elicitation request instead of executing.
 */
@Component
class McpServerGraphTools(
    private val principals: McpPrincipalService,
    private val mapper: ObjectMapper,
    private val clusterService: TopicClusterService,
    private val clusterRepo: TopicClusterRepo,
    private val memberRows: TopicClusterMemberRepo,
    private val subs: SubscriptionRepo,
    private val articles: ArticleRepo,
    private val provenanceService: ProvenanceService,
    private val entityService: EntityService,
    private val editionRepo: EditionRepo,
    private val editionService: EditionService,
    private val listQuery: ArticleListQuery,
) {
    @McpTool(name = "list_clusters", description = "Top topic clusters by growth rate.")
    fun listClusters(@McpToolParam(description = "Max clusters.", required = false) limit: Int?): CallToolOutcome {
        principals.current()
        val take = (limit ?: DEFAULT_CLUSTER_LIMIT).coerceIn(MIN_LIMIT, MAX_CLUSTER_LIMIT)
        val rows = clusterService.top(take)
        return serverResult(mapper, mapOf("clusters" to rows.map(::clusterJson)))
    }

    @McpTool(name = "get_cluster", description = "One topic cluster with scoped member articles.")
    fun getCluster(
        @McpToolParam(description = "Cluster id.", required = true) clusterId: String,
        @McpToolParam(description = "Max member articles.", required = false) limit: Int?,
    ): CallToolOutcome {
        val principal = principals.current()
        val resolved = clusterService.resolve(clusterId)
        val row = clusterRepo.findById(resolved).orElse(null)
            ?: throw ApiException(HttpStatus.NOT_FOUND, "Cluster not found")
        val take = (limit ?: DEFAULT_CLUSTER_LIMIT).coerceIn(MIN_LIMIT, MAX_CLUSTER_LIMIT)
        val feedIds = subs.findFeedIdsByUserId(principal.userId)
        val members = memberRows.findMemberRows(resolved, feedIds, PageRequest.of(0, take))
        val detail = clusterJson(row).plus(
            "articles" to members.map {
                mapOf(
                    "id" to it.id,
                    "title" to it.title,
                    "feedId" to it.feedId.toString(),
                    "publishedAt" to it.publishedAt.toEpochMilli(),
                )
            },
        )
        return serverResult(mapper, detail)
    }

    @McpTool(name = "story_coverage", description = "How the reader's library covers one article.")
    fun storyCoverage(@McpToolParam(description = "Article id.", required = true) articleId: String): CallToolOutcome {
        val principal = principals.current()
        val article = articles.findById(articleId).orElseThrow {
            ApiException(HttpStatus.NOT_FOUND, "Article not found")
        }
        if (!subs.existsByUserIdAndFeedId(principal.userId, article.feedId)) {
            throw ApiException(HttpStatus.NOT_FOUND, "Article not found")
        }
        val loaded = provenanceService.load(article, subs.findFeedIdsByUserId(principal.userId))
        val cluster = clusterService.forArticle(articleId)
        return serverResult(
            mapper,
            mapOf(
                "article" to mapOf("id" to article.id, "title" to article.title, "link" to article.link),
                "cluster" to cluster?.let { mapOf("id" to it.id, "label" to it.label) },
                "otherSources" to loaded.otherSources,
                "entities" to loaded.entities,
                "quotes" to loaded.quotes,
                "figures" to loaded.figures,
            ),
        )
    }

    @McpTool(name = "entity_dossier", description = "Library dossier for one recurring author or topic.")
    fun entityDossier(@McpToolParam(description = "Entity key.", required = true) key: String): CallToolOutcome {
        val principal = principals.current()
        return serverResult(mapper, entityService.dossier(principal.userId, key))
    }

    @McpTool(name = "list_editions", description = "The reader's recent newspaper editions.")
    fun listEditions(@McpToolParam(description = "Max editions.", required = false) limit: Int?): CallToolOutcome {
        val principal = principals.current()
        val take = (limit ?: DEFAULT_EDITION_LIMIT).coerceIn(MIN_LIMIT, MAX_EDITION_LIMIT)
        val rows = editionRepo.findByUserId(principal.userId, Sort.by("createdAt").descending()).take(take)
        return serverResult(mapper, mapOf("editions" to rows.map { it.toMeta() }))
    }

    @McpTool(name = "get_edition", description = "One newspaper edition with sections and tiers.")
    fun getEdition(@McpToolParam(description = "Edition id.", required = true) editionId: String): CallToolOutcome {
        val principal = principals.current()
        val id = try {
            UUID.fromString(editionId.trim())
        } catch (_: IllegalArgumentException) {
            throw ApiException(HttpStatus.BAD_REQUEST, "invalid edition id")
        }
        val row = editionRepo.findById(id).orElse(null)?.takeIf { it.userId == principal.userId }
            ?: throw ApiException(HttpStatus.NOT_FOUND, "no such edition")
        return serverResult(mapper, row.toDetail())
    }

    /**
     * Ranked article bundle for composing a newspaper in the client.
     * No server LLM call and no quota consumed: follow up per article
     * with fetch_body or story_coverage, then persist with publish_newspaper.
     */
    @McpTool(
        name = "newspaper_sources",
        description = "Ranked article bundle for composing a newspaper in the client.",
    )
    fun newspaperSources(
        @McpToolParam(description = "Window hours, 1-168.", required = false) windowHours: Int?,
        @McpToolParam(description = "Section count, 1-12.", required = false) sectionCount: Int?,
    ): CallToolOutcome {
        val principal = principals.current()
        val hours = toolWindowHours(windowHours)
        val count = toolSectionCount(sectionCount)
        val sections = editionService.frontPageSources(principal.userId, hours, count)
        return serverResult(mapper, mapOf("windowHours" to hours, "sections" to sections))
    }

    /**
     * Persists an agent-composed paper in the same Edition shape the web
     * client renders. The sections JSON carries agent prose over cited
     * library rows; every cited id must belong to the reader's library.
     */
    @McpTool(
        name = "publish_newspaper",
        description = "Publish an agent-composed newspaper. Requires write consent and confirm.",
    )
    fun publishNewspaper(
        context: McpModernRequestContext,
        @McpToolParam(description = "Sections JSON array.", required = true) sectionsJson: String,
        @McpToolParam(description = "Editorial opinion.", required = false) opinion: String?,
        @McpToolParam(description = "Must equal publish_newspaper.", required = true) confirm: String?,
    ): CallToolOutcome {
        val principal = principals.current()
        if (!principal.writesEnabled) throw ApiException(HttpStatus.FORBIDDEN, "write tools require client consent")
        if (!confirmationGiven(context, "publish_newspaper", confirm)) {
            return confirmationRequired("publish_newspaper", "publish a newspaper")
        }
        val specs = readSectionSpecs(mapper, sectionsJson)
        val byId = resolveCited(articles, subs, principal.userId, specs)
        val ids = specs.flatMap { it.articleIds }.distinct()
        val published = toPublished(specs, byId, listQuery.findExcerpts(ids))
        val row = editionService.publishEdition(principal.userId, "mcp:" + principal.clientId, opinion, published)
        return serverResult(mapper, publishJson(row))
    }

    /**
     * Builds a newspaper edition synchronously in 1-2 min. Consumes AI
     * quota once up front, like POST /editions/build. Server-side
     * alternative to the newspaper_sources/publish_newspaper flow.
     */
    @McpTool(
        name = "compose_newspaper",
        description = "Compose a newspaper edition. Requires write consent and confirm.",
    )
    fun composeNewspaper(
        context: McpModernRequestContext,
        @McpToolParam(description = "Window hours, 1-168.", required = false) windowHours: Int?,
        @McpToolParam(description = "Section count, 1-12.", required = false) sectionCount: Int?,
        @McpToolParam(description = "Must equal compose_newspaper.", required = true) confirm: String?,
    ): CallToolOutcome {
        val principal = principals.current()
        if (!principal.writesEnabled) throw ApiException(HttpStatus.FORBIDDEN, "write tools require client consent")
        if (!confirmationGiven(context, "compose_newspaper", confirm)) {
            return confirmationRequired("compose_newspaper", "compose a newspaper")
        }
        val hours = toolWindowHours(windowHours)
        val sections = toolSectionCount(sectionCount)
        val row = editionService.buildEdition(principal.userId, hours, sections)
        return serverResult(
            mapper,
            mapOf(
                "id" to row.id.toString(),
                "status" to row.status,
                "windowHours" to hours,
                "generatedAt" to row.createdAt.toEpochMilli(),
            ),
        )
    }
}

private const val DEFAULT_CLUSTER_LIMIT = 20
private const val MAX_CLUSTER_LIMIT = 50
private const val MIN_LIMIT = 1
private const val DEFAULT_EDITION_LIMIT = 7
private const val MAX_EDITION_LIMIT = 20
private const val MAX_WINDOW_HOURS = 168

private fun clusterJson(row: TopicClusterEntity): Map<String, Any> = mapOf(
    "id" to row.id,
    "label" to row.label,
    "memberCount" to row.memberCount,
    "growthRate" to row.growthRate,
    "firstSeen" to row.firstSeen.toEpochMilli(),
    "lastSeen" to row.lastSeen.toEpochMilli(),
)

private fun toolWindowHours(windowHours: Int?): Long {
    val hours = windowHours?.toLong() ?: EDITION_DEFAULT_WINDOW_HOURS
    if (hours < MIN_LIMIT || hours > MAX_WINDOW_HOURS) {
        throw ApiException(HttpStatus.BAD_REQUEST, "invalid windowHours")
    }
    return hours
}

private fun toolSectionCount(sectionCount: Int?): Int {
    val sections = sectionCount ?: EDITION_MAX_SECTIONS
    if (sections < MIN_LIMIT || sections > EDITION_MAX_SECTIONS) {
        throw ApiException(HttpStatus.BAD_REQUEST, "invalid sectionCount")
    }
    return sections
}

private fun publishJson(row: EditionEntity): Map<String, Any?> = mapOf(
    "id" to row.id.toString(),
    "status" to row.status,
    "generatedAt" to row.createdAt.toEpochMilli(),
    "model" to row.model,
)

private data class SectionSpec(
    val title: String,
    val topic: String?,
    val summary: String?,
    val articleIds: List<String>,
)

private fun readSectionSpecs(mapper: ObjectMapper, raw: String): List<SectionSpec> {
    val root = readSectionsRoot(mapper, raw)
    if (!root.isArray) throw ApiException(HttpStatus.BAD_REQUEST, "invalid sections")
    return root.map(::sectionSpecOf)
}

private fun readSectionsRoot(mapper: ObjectMapper, raw: String): JsonNode {
    val root = try {
        mapper.readTree(raw)
    } catch (_: Exception) {
        null
    } ?: throw ApiException(HttpStatus.BAD_REQUEST, "invalid sections")
    return root
}

private fun sectionSpecOf(node: JsonNode): SectionSpec = SectionSpec(
    title = node.path("title").takeIf { it.isTextual }?.asText().orEmpty(),
    topic = node.path("topic").takeIf { it.isTextual }?.asText(),
    summary = node.path("summary").takeIf { it.isTextual }?.asText(),
    articleIds = node.path("articleIds").takeIf { it.isArray }?.mapNotNull {
        it.takeIf { id -> id.isTextual }?.asText()
    } ?: emptyList(),
)

private fun resolveCited(
    articles: ArticleRepo,
    subs: SubscriptionRepo,
    userId: UUID,
    specs: List<SectionSpec>,
): Map<String, ArticleEntity> {
    val ids = specs.flatMap { it.articleIds }.distinct()
    val byId = articles.findAllById(ids).associateBy { it.id }
    for (id in ids) {
        val row = byId[id]
        if (row == null || !subs.existsByUserIdAndFeedId(userId, row.feedId)) {
            throw ApiException(HttpStatus.BAD_REQUEST, "article not available: " + id)
        }
    }
    return byId
}

private fun toPublished(
    specs: List<SectionSpec>,
    byId: Map<String, ArticleEntity>,
    excerpts: Map<String, String>,
): List<PublishedSection> = specs.map { spec ->
    PublishedSection(
        title = spec.title,
        topic = spec.topic,
        summary = spec.summary,
        cited = spec.articleIds.distinct().map { id ->
            PublishedCitation(id, byId.getValue(id).title, plainExcerpt(excerpts[id], EDITION_EXCERPT_CHARS))
        },
    )
}
