package siloapi.feeds

import java.io.File
import java.util.zip.CRC32
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class FeedIdentityMigrationTest {
    private val migrationDir = File("src/main/resources/db/migration")

    @Test
    fun `v4 migration merges duplicate feed urls and enforces uniqueness`() {
        val sql = File(migrationDir, "V4__feed_identity.sql").readText()
        assertTrue(sql.contains("UPDATE articles a", ignoreCase = true))
        assertTrue(sql.contains("DELETE FROM feeds", ignoreCase = true))
        assertTrue(sql.contains("CREATE UNIQUE INDEX IF NOT EXISTS feeds_xml_url_uidx", ignoreCase = true))
        assertTrue(sql.contains("PARTITION BY xml_url", ignoreCase = true))
    }

    @Test
    fun `v3 remains the topic signals migration applied in prod`() {
        val sql = File(migrationDir, "V3__topic_signals.sql").readText()
        assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS user_topic_signals", ignoreCase = true))
        assertTrue(File(migrationDir, "V5__interest_signal_aggregates.sql").isFile)
    }

    @Test
    fun `v6 enables pg_stat_statements and autovacuum thresholds for churning tables`() {
        val sql = File(migrationDir, "V6__postgres_tuning.sql").readText()
        assertTrue(
            sql.contains("current_setting('shared_preload_libraries') like '%pg_stat_statements%'", ignoreCase = true),
        )
        assertTrue(sql.contains("create extension if not exists pg_stat_statements", ignoreCase = true))
        assertTrue(
            sql.contains(
                "alter table articles set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05)",
                ignoreCase = true,
            ),
        )
        assertTrue(
            sql.contains(
                "alter table feeds set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05)",
                ignoreCase = true,
            ),
        )
        assertTrue(!sql.contains("interest_nodes", ignoreCase = true))
    }

    @Test
    fun `migration versions are unique`() {
        val versions = migrationDir.listFiles().orEmpty()
            .map { it.name.substringBefore("__") }
            .groupingBy { it }
            .eachCount()
        val duplicates = versions.filterValues { it > 1 }.keys
        assertTrue(duplicates.isEmpty(), "duplicate migration versions: $duplicates")
    }

    @Test
    fun `applied migration checksums stay stable`() {
        val applied = mapOf(
            "V1__silo_schema.sql" to -307488063,
            "V2__interest_graph.sql" to -14297250,
            "V3__topic_signals.sql" to -95928658,
            "V4__feed_identity.sql" to 1096428431,
            "V5__interest_signal_aggregates.sql" to -1274636277,
            "V6__postgres_tuning.sql" to 147561860,
        )
        for ((name, expected) in applied) {
            val checksum = flywayChecksum(File(migrationDir, name))
            assertEquals(expected, checksum, "$name checksum changed; do not edit an applied migration")
        }
    }

    private fun flywayChecksum(file: File): Int {
        val crc = CRC32()
        file.readLines(Charsets.UTF_8).forEach { line -> crc.update(line.toByteArray(Charsets.UTF_8)) }
        return crc.value.toInt()
    }
}
