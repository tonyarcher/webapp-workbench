package timesupapi.fetch
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import timesupapi.activitypub.ActivityPubFetcher
import timesupapi.activitypub.PinnedActivityPubFetcher
import timesupapi.platform.settingsFromEnv
@Configuration
class FetchBeans {
    @Bean
    fun pageFetcher(robots: RobotsGate): PageFetcher =
        HttpPageFetcher(settingsFromEnv(System.getenv()).allowLocalFetch, robots = robots)

    @Bean
    fun activityPubFetcher(robots: RobotsGate): ActivityPubFetcher =
        PinnedActivityPubFetcher(settingsFromEnv(System.getenv()).allowLocalFetch, robots)
}
