package timesupapi.bundles

data class BundleFeed(val title: String, val xmlUrl: String, val htmlUrl: String? = null)

data class BundleDef(
    val id: String,
    val title: String,
    val description: String,
    val topic: String,
    val updatedAt: String,
    val updateNotes: String,
    val feeds: List<BundleFeed>,
)

data class BundleJson(
    val id: String,
    val title: String,
    val description: String,
    val topic: String,
    val updatedAt: String,
    val updateNotes: String,
    val feeds: List<BundleFeed>,
    val feedCount: Int = feeds.size,
)

object BundleCatalog {
    val all: List<BundleDef> = listOf(
        BundleDef(
            id = "tech-essentials",
            title = "Tech essentials",
            description = "Major technology news and analysis from established sources.",
            topic = "Technology",
            updatedAt = "2026-05-01",
            updateNotes = "Initial pack with broad tech coverage.",
            feeds = listOf(
                BundleFeed(
                    "Ars Technica",
                    "https://feeds.arstechnica.com/arstechnica/index",
                    "https://arstechnica.com",
                ),
                BundleFeed("The Verge", "https://www.theverge.com/rss/index.xml", "https://www.theverge.com"),
                BundleFeed("Hacker News", "https://hnrss.org/frontpage", "https://news.ycombinator.com"),
                BundleFeed(
                    "MIT Technology Review",
                    "https://www.technologyreview.com/feed/",
                    "https://www.technologyreview.com",
                ),
                BundleFeed("LWN.net", "https://lwn.net/headlines/rss", "https://lwn.net"),
            ),
        ),
        BundleDef(
            id = "world-news",
            title = "World news",
            description = "International reporting from public newsrooms.",
            topic = "News",
            updatedAt = "2026-05-01",
            updateNotes = "Initial pack with global headlines.",
            feeds = listOf(
                BundleFeed(
                    "BBC News - World",
                    "https://feeds.bbci.co.uk/news/world/rss.xml",
                    "https://www.bbc.com/news/world",
                ),
                BundleFeed("NPR News", "https://feeds.npr.org/1001/rss.xml", "https://www.npr.org/sections/news/"),
                BundleFeed(
                    "Reuters World",
                    "https://www.reutersagency.com/feed/?best-topics=political-general&post_type=best",
                    "https://www.reuters.com/world/",
                ),
                BundleFeed(
                    "The Guardian World",
                    "https://www.theguardian.com/world/rss",
                    "https://www.theguardian.com/world",
                ),
                BundleFeed("Al Jazeera", "https://www.aljazeera.com/xml/rss/all.xml", "https://www.aljazeera.com"),
            ),
        ),
        BundleDef(
            id = "science",
            title = "Science",
            description = "Science news, research summaries, and explainers.",
            topic = "Science",
            updatedAt = "2026-05-01",
            updateNotes = "Initial pack covering science and nature.",
            feeds = listOf(
                BundleFeed("Nature", "https://www.nature.com/nature.rss", "https://www.nature.com"),
                BundleFeed("ScienceDaily", "https://www.sciencedaily.com/rss/all.xml", "https://www.sciencedaily.com"),
                BundleFeed("NASA Breaking News", "https://www.nasa.gov/news-release/feed/", "https://www.nasa.gov"),
                BundleFeed("Quanta Magazine", "https://api.quantamagazine.org/feed/", "https://www.quantamagazine.org"),
                BundleFeed(
                    "Scientific American",
                    "http://rss.sciam.com/ScientificAmerican-Global",
                    "https://www.scientificamerican.com",
                ),
            ),
        ),
        BundleDef(
            id = "developer",
            title = "Developer",
            description = "Software engineering, web platform, and open source.",
            topic = "Development",
            updatedAt = "2026-05-01",
            updateNotes = "Initial pack for software developers.",
            feeds = listOf(
                BundleFeed("Martin Fowler", "https://martinfowler.com/feed.atom", "https://martinfowler.com"),
                BundleFeed("Go Blog", "https://go.dev/blog/feed.atom", "https://go.dev/blog/"),
                BundleFeed("Rust Blog", "https://blog.rust-lang.org/feed.xml", "https://blog.rust-lang.org"),
                BundleFeed(
                    "Kotlin Blog",
                    "https://blog.jetbrains.com/kotlin/feed/",
                    "https://blog.jetbrains.com/kotlin/",
                ),
                BundleFeed("web.dev", "https://web.dev/feed.xml", "https://web.dev"),
            ),
        ),
    )

    fun byId(id: String): BundleDef? = all.find { it.id == id }

    fun toJson(def: BundleDef): BundleJson = BundleJson(
        id = def.id,
        title = def.title,
        description = def.description,
        topic = def.topic,
        updatedAt = def.updatedAt,
        updateNotes = def.updateNotes,
        feeds = def.feeds,
    )
}
