package siloapi.config

import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import siloapi.db.dataSource
import siloapi.db.ensureDatabase
import javax.sql.DataSource

@Configuration
class DataSourceConfig {
    @Bean
    fun dataSource(): DataSource {
        val url = System.getenv("DATABASE_URL").orEmpty()
        require(url.isNotBlank()) { "DATABASE_URL required" }
        ensureDatabase(url)
        return dataSource(url)
    }
}
