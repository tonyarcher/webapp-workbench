package timesupapi.provenance

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleRepo
import timesupapi.clusters.ArticleTopicEntity
import timesupapi.clusters.ArticleTopicRepo
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import java.time.Instant
import java.util.Optional
import java.util.UUID

class ProvenanceServiceTest {
    private val feeds: FeedRepo = mock()
    private val evidence: ArticleEvidenceRepo = mock()
    private val articles: ArticleRepo = mock()
    private val topics: ArticleTopicRepo = mock()
    private val service = ProvenanceService(feeds, evidence, articles, topics)
    private val feedId = UUID.randomUUID()
    private val otherFeedId = UUID.randomUUID()
    private val fetchedAt = Instant.parse("2026-11-23T00:00:00Z")

    private fun article(id: String = "a1", feed: UUID = feedId, normLink: String? = null, author: String? = null) =
        ArticleEntity(
            id = id,
            feedId = feed,
            author = author,
            normLink = normLink,
            sourceKind = "scrape",
            connectorId = "rss",
            connectorVersion = "1",
            fetchMode = "full",
            canonicalUrl = "https://example.com/canonical",
            sourceUrl = "https://example.com/source",
            fetchedAt = fetchedAt,
        )

    private fun stubEvidence() {
        whenever(evidence.findByArticleIdOrderByKindAscIdAsc("a1")).thenReturn(
            listOf(
                ArticleEvidenceEntity(id = "id1", articleId = "a1", kind = "figure", evidenceText = "Growth hit 12%"),
                ArticleEvidenceEntity(id = "id2", articleId = "a1", kind = "quote", evidenceText = "Officials said it"),
            ),
        )
    }

    private fun stubNoExtras() {
        whenever(articles.findByNormLinkAndFeedIdIn(org.mockito.kotlin.any(), org.mockito.kotlin.any()))
            .thenReturn(emptyList())
        whenever(topics.findByArticleId("a1")).thenReturn(emptyList())
    }

    @Test
    fun mapsTheSourceRowAndStoredEvidence() {
        whenever(feeds.findAllById(listOf(feedId))).thenReturn(listOf(FeedEntity(id = feedId, title = "Example Feed")))
        stubEvidence()
        stubNoExtras()

        val result = service.load(article(), listOf(feedId))

        assertSource(result.source)
        assertEquals(1, result.quotes.size)
        assertEquals("id2", result.quotes.single().id)
        assertEquals(1, result.figures.size)
        assertTrue(result.figures.single().text.contains("12%"))
        assertEquals("a1", result.figures.single().articleId)
        assertTrue(result.entities.isEmpty())
        assertTrue(result.otherSources.isEmpty())
    }

    private fun assertSource(source: SourceRowJson) {
        assertEquals("a1", source.articleId)
        assertEquals(feedId.toString(), source.feedId)
        assertEquals("Example Feed", source.feedTitle)
        assertEquals("scrape", source.sourceKind)
        assertEquals("full", source.fetchMode)
        assertEquals("rss", source.connectorId)
        assertEquals("1", source.connectorVersion)
        assertEquals("https://example.com/canonical", source.canonicalUrl)
        assertEquals("https://example.com/source", source.sourceUrl)
        assertEquals(fetchedAt.toEpochMilli(), source.fetchedAt)
    }

    @Test
    fun missingFeedAndNoEvidenceStillReturnTheSourceRow() {
        whenever(feeds.findAllById(listOf(feedId))).thenReturn(emptyList())
        whenever(evidence.findByArticleIdOrderByKindAscIdAsc("a1")).thenReturn(emptyList())
        stubNoExtras()

        val result = service.load(article(), listOf(feedId))

        assertEquals("", result.source.feedTitle)
        assertTrue(result.quotes.isEmpty())
        assertTrue(result.figures.isEmpty())
    }

    @Test
    fun linksAuthorAndTopicDossiersOnce() {
        whenever(feeds.findAllById(listOf(feedId))).thenReturn(emptyList())
        whenever(evidence.findByArticleIdOrderByKindAscIdAsc("a1")).thenReturn(emptyList())
        whenever(articles.findByNormLinkAndFeedIdIn(org.mockito.kotlin.any(), org.mockito.kotlin.any()))
            .thenReturn(emptyList())
        whenever(topics.findByArticleId("a1")).thenReturn(
            listOf(
                ArticleTopicEntity(articleId = "a1", topicKey = "phrase:energy market"),
                ArticleTopicEntity(articleId = "a1", topicKey = "phrase:energy market"),
                ArticleTopicEntity(articleId = "a1", topicKey = "phrase:\u00e9conomie"),
                ArticleTopicEntity(articleId = "a1", topicKey = "phrase:link:https://example.com/story"),
            ),
        )

        val result = service.load(article(author = " Ada Lovelace "), listOf(feedId))

        assertEquals(
            listOf("author:Ada Lovelace", "topic:energy market", "topic:\u00e9conomie"),
            result.entities.map {
                it.key
            },
        )
        assertEquals(listOf("author", "topic", "topic"), result.entities.map { it.kind })
    }

    @Test
    fun otherSourcesListTheSameStoryFromSubscribedFeedsOnly() {
        val other = article(id = "a2", feed = otherFeedId, normLink = "example.com/story")
        val duplicate = article(id = "a3", feed = otherFeedId, normLink = "example.com/story")
        whenever(feeds.findAllById(listOf(feedId, otherFeedId)))
            .thenReturn(listOf(FeedEntity(id = feedId, title = "Mine"), FeedEntity(id = otherFeedId, title = "Other")))
        whenever(evidence.findByArticleIdOrderByKindAscIdAsc("a1")).thenReturn(emptyList())
        whenever(topics.findByArticleId("a1")).thenReturn(emptyList())
        whenever(articles.findByNormLinkAndFeedIdIn("example.com/story", listOf(feedId, otherFeedId)))
            .thenReturn(listOf(other, duplicate))

        val result = service.load(article(normLink = "example.com/story"), listOf(feedId, otherFeedId))

        assertEquals(listOf("a2", "a3"), result.otherSources.map { it.articleId })
        assertEquals(listOf("Other", "Other"), result.otherSources.map { it.feedTitle })
        assertEquals("Mine", result.source.feedTitle)
    }

    @Test
    fun noNormLinkOrNoFeedsMeansNoOtherSources() {
        whenever(feeds.findAllById(listOf(feedId))).thenReturn(emptyList())
        whenever(evidence.findByArticleIdOrderByKindAscIdAsc("a1")).thenReturn(emptyList())
        whenever(topics.findByArticleId("a1")).thenReturn(emptyList())

        assertTrue(service.load(article(), listOf(feedId)).otherSources.isEmpty())
        assertTrue(service.load(article(normLink = "example.com/story"), emptyList()).otherSources.isEmpty())
        assertTrue(service.load(article(normLink = "  "), listOf(feedId)).otherSources.isEmpty())
    }
}
