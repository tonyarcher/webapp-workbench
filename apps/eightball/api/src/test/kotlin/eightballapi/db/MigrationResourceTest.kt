package eightballapi.db

import org.junit.jupiter.api.Test
import org.springframework.boot.env.YamlPropertySourceLoader
import org.springframework.core.io.ClassPathResource
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class MigrationResourceTest {
    @Test
    fun schemaMigrationIsOnClasspath() {
        val url = Thread.currentThread().contextClassLoader
            .getResource("db/migration/V1__eightball_schema.sql")
        assertNotNull(url)
        val sql = url.readText()
        assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS users"))
        assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS user_settings"))
    }

    @Test
    fun flywayDoesNotBaselineFreshDatabase() {
        // Read the parsed property, not a line of the file, so this keeps
        // testing the setting rather than the syntax it happens to be written in.
        val properties = YamlPropertySourceLoader()
            .load("application", ClassPathResource("application.yml"))
            .first()
        assertEquals(false, properties.getProperty("spring.flyway.baseline-on-migrate"))
    }
}
