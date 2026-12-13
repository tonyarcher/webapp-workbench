package userapi.db

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Exercises V21 against Postgres: the eightball client and its exact origins. */
class EightballClientMigrationPostgresTest {
    @Test
    fun eightballClientHasExactRedirectOrigins() {
        PostgresMigration.withSchema {
            PostgresMigration.migrate("20")
            PostgresMigration.migrate("21")
            assertClientAndRedirects()
        }
    }

    private fun assertClientAndRedirects() {
        assertTrue(
            PostgresMigration.count(
                "SELECT count(*) FROM ${PostgresMigration.SCHEMA}.oauth_clients WHERE client_id = 'eightball'",
            ) == 1,
        )
        val redirects = PostgresMigration.query(
            "SELECT redirect_uri FROM ${PostgresMigration.SCHEMA}.oauth_redirect_uris " +
                "WHERE client_id = 'eightball' ORDER BY redirect_uri",
        ) { it.getString("redirect_uri") }
        assertEquals(
            listOf(
                "http://127.0.0.1/eightball/",
                "http://127.0.0.1:5173/",
                "http://localhost/eightball/",
                "http://localhost:5173/",
                "https://assets.10.0.0.63.nip.io/eightball/",
                "https://thinkpad.lan/eightball/",
            ),
            redirects,
        )
    }
}
