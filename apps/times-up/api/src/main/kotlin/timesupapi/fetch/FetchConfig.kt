package timesupapi.fetch
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import timesupapi.fetch.FeedFetcher
@Configuration
class FetchConfig {
    @Bean
    fun robotsGate(): RobotsGate = RobotsGate(HttpRobotsFetcher(allowLocalFetchFromEnv(System.getenv())))

    @Bean
    fun feedFetcher(robots: RobotsGate): FeedFetcher = HttpFeedFetcher(allowLocalFetchFromEnv(System.getenv()), robots)
}

internal fun feedFetcherFor(env: Map<String, String>, robots: RobotsGate? = null): FeedFetcher =
    HttpFeedFetcher(allowLocalFetchFromEnv(env), robots)

internal fun allowLocalFetchFromEnv(env: Map<String, String>): Boolean =
    (env["TIMES_UP_ALLOW_LOCAL_FETCH"] ?: env["RSS_ALLOW_LOCAL_FETCH"]) == "1"
