package timesupapi.storage
import jakarta.annotation.PreDestroy
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import software.amazon.awssdk.services.s3.S3Client
import timesupapi.articles.ArticleRepo
import timesupapi.storage.ArticleBodyRepo

@Configuration
class BodyStoreConfig {
    private var s3Client: S3Client? = null

    @Bean
    fun bodyObjectStoreConfig(): BodyObjectStoreConfig = bodyObjectStoreConfigFromEnv()

    @Bean
    fun bodyObjectClient(config: BodyObjectStoreConfig): BodyObjectClient {
        if (!config.enabled()) return NoopBodyObjectClient()
        val client = buildS3Client(config).also { s3Client = it }
        return S3BodyObjectClient(client, config.bucket)
    }

    @Bean
    fun bodyStore(
        articles: ArticleRepo,
        bodies: ArticleBodyRepo,
        objectClient: BodyObjectClient,
        config: BodyObjectStoreConfig,
    ): BodyStore = DbBodyStore(articles, bodies, objectClient, config)

    @Bean
    fun bodyReadThrough(store: BodyStore): BodyReadThrough = BodyReadThrough(store)

    @PreDestroy
    fun close() {
        try {
            s3Client?.close()
        } catch (_: Exception) {}
        s3Client = null
    }
}
