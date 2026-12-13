package timesupapi.fetch
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import timesupapi.activitypub.ActivityPubFetcher
import timesupapi.activitypub.PinnedActivityPubFetcher
import timesupapi.atprotocol.AtprotocolFetcher
import timesupapi.atprotocol.PinnedAtprotocolFetcher
import timesupapi.platform.settingsFromEnv
import timesupapi.reddit.PinnedRedditClient
import timesupapi.reddit.REDDIT_DEFAULT_USER_AGENT
import timesupapi.reddit.RedditClient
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

    @Bean
    fun siloInterestPublisher(
        lane: timesupapi.interests.PromotionLaneService,
        mutes: timesupapi.interests.MuteService,
        interests: timesupapi.interests.InterestRepo,
    ): timesupapi.silo.SiloInterestPublisher = timesupapi.silo.HttpSiloInterestPublisher(
        lane = lane,
        mutes = mutes,
        interests = interests,
        baseUrl = System.getenv("SILO_BASE_URL"),
        token = System.getenv("SILO_TOKEN"),
    )

    @Bean
    fun siloMirror(): timesupapi.silo.SiloMirror = timesupapi.silo.HttpSiloMirror(
        baseUrl = System.getenv("SILO_BASE_URL"),
        token = System.getenv("SILO_TOKEN"),
    )

    @Bean
    fun redditClient(): RedditClient = PinnedRedditClient(
        allowLocal = settingsFromEnv(System.getenv()).allowLocalFetch,
        clientId = System.getenv("REDDIT_CLIENT_ID"),
        clientSecret = System.getenv("REDDIT_CLIENT_SECRET"),
        userAgent = System.getenv("REDDIT_USER_AGENT")?.takeIf { it.isNotBlank() } ?: REDDIT_DEFAULT_USER_AGENT,
    )
}
