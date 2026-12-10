package siloapi.articles

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "articles")
class ArticleEntity(
    @Id
    var id: String = "",
    @Column(name = "feed_id", nullable = false)
    var feedId: UUID = UUID(0, 0),
    var guid: String = "",
    var title: String = "",
    var link: String? = null,
    @Column(name = "norm_link")
    var normLink: String? = null,
    var domain: String? = null,
    var author: String? = null,
    var summary: String? = null,
    var excerpt: String? = null,
    var image: String? = null,
    @Column(name = "source_kind")
    var sourceKind: String? = null,
    @Column(name = "canonical_url")
    var canonicalUrl: String? = null,
    @Column(name = "source_url")
    var sourceUrl: String? = null,
    var comments: Int? = null,
    @Column(name = "published_at")
    var publishedAt: Instant = Instant.now(),
    @Column(name = "fetched_at")
    var fetchedAt: Instant = Instant.now(),
)
