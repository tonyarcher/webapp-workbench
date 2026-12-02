package timesupapi.bundles

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class BundleCatalogTest {
    @Test
    fun catalogHasCuratedBundlesWithValidFeeds() {
        assertTrue(BundleCatalog.all.size >= 3)
        val ids = BundleCatalog.all.map { it.id }
        assertEquals(ids.size, ids.toSet().size)
        for (b in BundleCatalog.all) {
            assertTrue(b.id.isNotBlank())
            assertTrue(b.title.isNotBlank())
            assertTrue(b.description.isNotBlank())
            assertTrue(b.topic.isNotBlank())
            assertTrue(b.updatedAt.isNotBlank())
            assertTrue(b.updateNotes.isNotBlank())
            assertTrue(b.feeds.size >= 3)
            for (f in b.feeds) {
                assertTrue(f.title.isNotBlank(), "feed title blank in ${b.id}")
                assertTrue(
                    f.xmlUrl.startsWith("http://") || f.xmlUrl.startsWith("https://"),
                    "bad url in ${b.id}: ${f.xmlUrl}",
                )
            }
        }
    }

    @Test
    fun opmlContainsAllFeeds() {
        val b = BundleCatalog.all.first()
        val xml = buildBundleOpml(b)
        assertTrue(xml.contains("<opml version=\"2.0\">"))
        for (f in b.feeds) assertTrue(xml.contains(f.xmlUrl))
    }
}
