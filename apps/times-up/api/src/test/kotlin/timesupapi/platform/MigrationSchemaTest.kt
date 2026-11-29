package timesupapi.platform

import kotlin.test.Test
import kotlin.test.assertTrue

class MigrationSchemaTest {
    @Test
    fun supportingIndexesAreDeclared() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V28__supporting_indexes.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("idx_subscriptions_feed_id"))
        assertTrue(sql.contains("idx_feed_sync_due"))
        assertTrue(sql.contains("idx_article_state_article_id"))
    }

    @Test
    fun importBatchFingerprintIsUniquePerUser() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V35__import_batch_fingerprint.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("idx_import_batches_user_fingerprint"))
        assertTrue(sql.contains("(user_id, fingerprint)"))
    }

    @Test
    fun sourceProfilesBackfillFromSourceInterests() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V36__backfill_source_profiles.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("INSERT INTO sources"))
        assertTrue(sql.contains("i.kind = 'SOURCE'"))
        assertTrue(sql.contains("ON CONFLICT (user_id, key)"))
    }

    @Test
    fun resolutionCacheStoresBackoff() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V37__resolution_backoff.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("next_attempt_at"))
    }

    @Test
    fun sourceApprovalsTrackReversibleDecisions() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V38__source_approvals.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("source_approvals"))
        assertTrue(sql.contains("undone_at"))
    }

    @Test
    fun sourcesTrackTheirImportBatch() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V39__source_import_batches.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("batch_id"))
        assertTrue(sql.contains("idx_sources_batch"))
    }

    @Test
    fun sourcesPersistCandidateSkips() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V40__source_candidate_skips.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("skipped_at"))
        assertTrue(sql.contains("skip_reason"))
        assertTrue(sql.contains("idx_sources_skipped"))
    }
}
