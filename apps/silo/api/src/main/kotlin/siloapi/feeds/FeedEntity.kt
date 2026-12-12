package siloapi.feeds

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.Table
import java.time.Instant
import java.util.UUID

@Entity
@Table(name = "feeds")
class FeedEntity(
    // No @GeneratedValue: ids are assigned by the importer (Times Up owns
    // feed identity). Hibernate merge-on-new-row with a generated UUID
    // throws optimistic-lock failures; assigned ids persist/merge cleanly.
    @Id
    var id: UUID? = null,
    @Column(name = "xml_url", nullable = false)
    var xmlUrl: String = "",
    @Column(name = "site_url")
    var siteUrl: String? = null,
    var title: String = "",
    @Column(name = "icon")
    var icon: String? = null,
    @Column(name = "added_at")
    var addedAt: Instant = Instant.now(),
    @Column(name = "source_kind")
    var sourceKind: String = "rss",
    @Column(name = "page_url")
    var pageUrl: String? = null,
)
