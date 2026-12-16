package userapi.db

import kotlin.test.Test
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class MigrationResourceTest {
    @Test
    fun phase0MigrationIsOnClasspath() {
        val url = Thread.currentThread().contextClassLoader
            .getResource("db/migration/V1__pgcrypto.sql")
        assertNotNull(url)
        val sql = url.readText()
        assertTrue(sql.contains("CREATE EXTENSION IF NOT EXISTS pgcrypto"))
    }

    @Test
    fun accountsMigrationIsOnClasspath() {
        val url = Thread.currentThread().contextClassLoader
            .getResource("db/migration/V2__accounts.sql")
        assertNotNull(url)
        val sql = url.readText()
        assertTrue(sql.contains("CREATE TABLE users"))
        assertTrue(sql.contains("CREATE TABLE sessions"))
    }

    @Test
    fun totpMigrationIsOnClasspath() {
        val url = Thread.currentThread().contextClassLoader
            .getResource("db/migration/V3__totp.sql")
        assertNotNull(url)
        val sql = url.readText()
        assertTrue(sql.contains("totp_secret"))
        assertTrue(sql.contains("backup_codes"))
    }

    @Test
    fun passkeyMigrationIsOnClasspath() {
        val url = Thread.currentThread().contextClassLoader
            .getResource("db/migration/V4__passkeys.sql")
        assertNotNull(url)
        val sql = url.readText()
        assertTrue(sql.contains("CREATE TABLE passkeys"))
    }

    @Test
    fun oauthMigrationIsOnClasspath() {
        val url = Thread.currentThread().contextClassLoader
            .getResource("db/migration/V5__oauth.sql")
        assertNotNull(url)
        val sql = url.readText()
        assertTrue(sql.contains("oauth_auth_codes"))
    }

    @Test
    fun oauthClientsMigrationIsOnClasspath() {
        val url = Thread.currentThread().contextClassLoader
            .getResource("db/migration/V6__oauth_clients.sql")
        assertNotNull(url)
        val sql = url.readText()
        assertTrue(sql.contains("oauth_clients"))
        assertTrue(sql.contains("oauth_redirect_uris"))
    }

    @Test
    fun sloanClientMigrationIsOnClasspath() {
        // V7 seeded the client as stock-game and is immutable; V23 renamed it.
        val v7 = Thread.currentThread().contextClassLoader
            .getResource("db/migration/V7__stock_game_client.sql")
        assertNotNull(v7)
        assertTrue(v7.readText().contains("stock-game"))
        val url = Thread.currentThread().contextClassLoader
            .getResource("db/migration/V23__sloan_client.sql")
        assertNotNull(url)
        val sql = url.readText()
        assertTrue(sql.contains("'sloan'"))
        assertTrue(sql.contains("/sloan/"))
        assertTrue(sql.contains("stock-game"))
    }

    @Test
    fun rateLimitMigrationIsOnClasspath() {
        val url = Thread.currentThread().contextClassLoader
            .getResource("db/migration/V8__rate_limits.sql")
        assertNotNull(url)
        val sql = url.readText()
        assertTrue(sql.contains("CREATE TABLE rate_limit_buckets"))
        assertTrue(sql.contains("window_started_at"))
        assertTrue(sql.contains("hits"))
    }

    @Test
    fun profileMetaMigrationIsOnClasspath() {
        val url = Thread.currentThread().contextClassLoader
            .getResource("db/migration/V22__user_profile_meta.sql")
        assertNotNull(url)
        val sql = url.readText()
        assertTrue(sql.contains("create table user_profile_meta"))
        assertTrue(sql.contains("apps_filter"))
        assertTrue(sql.contains("apps_pinned"))
        assertTrue(sql.contains("on delete cascade"))
    }

    @Test
    fun fediverseMigrationIsOnClasspath() {
        val url = Thread.currentThread().contextClassLoader
            .getResource("db/migration/V19__fediverse.sql")
        assertNotNull(url)
        val sql = url.readText()
        assertTrue(sql.contains("CREATE TABLE fediverse_identities"))
        assertTrue(sql.contains("CREATE TABLE fediverse_pending"))
        assertTrue(sql.contains("UNIQUE (host, remote_account_id)"))
        assertTrue(sql.contains("ON DELETE CASCADE"))
        assertTrue(!sql.contains("access_token"))
    }

    @Test
    fun eightballClientMigrationIsOnClasspath() {
        val url = Thread.currentThread().contextClassLoader
            .getResource("db/migration/V21__eightball_client.sql")
        assertNotNull(url)
        val sql = url.readText()
        assertTrue(sql.contains("'eightball'"))
        assertTrue(sql.contains("https://thinkpad.lan/eightball/"))
        assertTrue(sql.contains("http://localhost:5173/"))
    }
}
