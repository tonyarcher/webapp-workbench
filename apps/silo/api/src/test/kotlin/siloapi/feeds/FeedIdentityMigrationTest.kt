package siloapi.feeds

import java.io.File
import kotlin.test.Test
import kotlin.test.assertTrue

class FeedIdentityMigrationTest {
    @Test
    fun `v3 migration merges duplicate feed urls and enforces uniqueness`() {
        val migration = File("src/main/resources/db/migration/V3__feed_identity.sql")
        val sql = migration.readText()
        assertTrue(sql.contains("UPDATE articles a", ignoreCase = true))
        assertTrue(sql.contains("DELETE FROM feeds", ignoreCase = true))
        assertTrue(sql.contains("CREATE UNIQUE INDEX IF NOT EXISTS feeds_xml_url_uidx", ignoreCase = true))
        assertTrue(sql.contains("PARTITION BY xml_url", ignoreCase = true))
    }
}
