package timesupapi.fetch
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import timesupapi.activitypub.ActivityPubFetcher
import timesupapi.activitypub.PinnedActivityPubFetcher
import timesupapi.atprotocol.AtprotocolFetcher
import timesupapi.atprotocol.PinnedAtprotocolFetcher
import timesupapi.platform.settingsFromEnv
@Configuration
class FetchBeans {
    @Bean
    fun pageFetcher(robots: RobotsGate): PageFetcher =
        HttpPageFetcher(settingsFromEnv(System.getenv()).allowLocalFetch, robots = robots)

    @Bean
    fun activityPubFetcher(robots: RobotsGate): ActivityPubFetcher =
        PinnedActivityPubFetcher(settingsFromEnv(System.getenv()).allowLocalFetch, robots)

    @Bean
    fun atprotocolFetcher(): AtprotocolFetcher =
        PinnedAtprotocolFetcher(settingsFromEnv(System.getenv()).allowLocalFetch)
}
