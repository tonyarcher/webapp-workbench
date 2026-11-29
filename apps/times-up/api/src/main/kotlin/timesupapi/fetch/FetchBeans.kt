package timesupapi.fetch
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import timesupapi.platform.settingsFromEnv
@Configuration
class FetchBeans {
    @Bean
    fun pageFetcher(robots: RobotsGate): PageFetcher =
        HttpPageFetcher(settingsFromEnv(System.getenv()).allowLocalFetch, robots = robots)
}
