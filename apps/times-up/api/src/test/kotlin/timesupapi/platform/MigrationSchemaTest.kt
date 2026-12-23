package timesupapi.platform

import kotlin.test.Test
import kotlin.test.assertFalse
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
        val normalized = sql.replace(Regex("\\s+"), " ")
        assertTrue(normalized.contains("INSERT INTO sources ("))
        assertTrue(normalized.contains("i.kind = 'SOURCE'"))
        assertTrue(normalized.contains("ON CONFLICT (user_id, key)"))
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

    @Test
    fun interestsTrackManualEditsForPortableConflicts() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V44__interest_manual_edit_timestamps.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("edited_at"))
    }

    @Test
    fun resolutionCachePersistsDiscoveredFeedUrls() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V45__resolution_feed_url_cache.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("feed_urls"))
    }

    @Test
    fun sourcesPersistResolutionDueTimes() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V46__source_resolution_due_times.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("next_attempt_at"))
        assertTrue(sql.contains("idx_sources_resolution_due"))
    }

    @Test
    fun muteRulesPreserveClientIdsAndSyncVersions() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V43__versioned_mute_sync.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("client_id"))
        assertTrue(sql.contains("idx_mute_rules_user_client"))
        assertTrue(sql.contains("mute_rule_state"))
        assertTrue(sql.contains("version"))
    }

    @Test
    fun importBatchesPersistPayloadsAndOffsets() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V42__resumable_import_payloads.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("topics_text"))
        assertTrue(sql.contains("sources_text"))
        assertTrue(sql.contains("topic_offset"))
        assertTrue(sql.contains("source_offset"))
    }

    @Test
    fun boardShareTokenIsUniqueWhenPresent() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V52__board_share_token.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("share_token"))
        assertTrue(sql.contains("boards_share_token_idx"))
    }

    @Test
    fun interestActionLogStoresOnlyCounters() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V41__interest_action_log.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("interest_action_log"))
        assertTrue(sql.contains("duration_ms"))
        assertTrue(sql.contains("idx_interest_action_user_created"))
        assertFalse(sql.contains("label"))
        assertFalse(sql.contains("url"))
        assertFalse(sql.contains("title"))
    }

    @Test
    fun userSettingsAreUniquePerKey() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V49__user_settings.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("user_settings"))
        assertTrue(sql.contains("UNIQUE (user_id, setting_key)"))
    }

    @Test
    fun userNotesAreUniquePerArticle() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V55__user_notes.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("user_notes"))
        assertTrue(sql.contains("unique (user_id, article_id)"))
        assertTrue(sql.contains("updated_at"))
    }

    @Test
    fun postgresTuningGuardsExtensionAndTightensHotTableAutovacuum() {
        val sql = checkNotNull(javaClass.getResourceAsStream("/db/migration/V79__postgres_tuning.sql"))
            .bufferedReader().use { it.readText() }
        assertTrue(sql.contains("current_setting('shared_preload_libraries') like '%pg_stat_statements%'"))
        assertTrue(sql.contains("create extension if not exists pg_stat_statements"))
        for (table in listOf(
            "articles",
            "article_topics",
            "article_state",
            "article_evidence",
            "article_bodies",
            "interest_action_log",
        )) {
            assertTrue(
                sql.contains("alter table $table set (autovacuum_vacuum_scale_factor = 0.05"),
                "missing autovacuum tuning for $table",
            )
        }
    }
}
