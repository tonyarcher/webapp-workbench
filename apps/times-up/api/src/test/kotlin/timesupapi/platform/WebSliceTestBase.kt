package timesupapi.platform

import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.transaction.PlatformTransactionManager
import timesupapi.activitypub.ActivityPubController
import timesupapi.activitypub.ActivityPubResolver
import timesupapi.ai.AiController
import timesupapi.ai.AiHighlightService
import timesupapi.ai.AiService
import timesupapi.articles.ArticleDetailController
import timesupapi.articles.ArticleExtractController
import timesupapi.articles.ArticleImageController
import timesupapi.articles.ArticleImageService
import timesupapi.articles.ArticleListController
import timesupapi.articles.ArticleListQuery
import timesupapi.articles.ArticleRepo
import timesupapi.articles.ArticleScoreRepo
import timesupapi.articles.ArticleStateRepo
import timesupapi.articles.ArticleWriteController
import timesupapi.articles.HomeController
import timesupapi.articles.HomeService
import timesupapi.articles.SearchMetricsRecorder
import timesupapi.ask.AskController
import timesupapi.ask.AskService
import timesupapi.atprotocol.AtprotocolController
import timesupapi.atprotocol.AtprotocolResolver
import timesupapi.boards.BoardController
import timesupapi.boards.BoardEntryController
import timesupapi.boards.BoardEntryExportController
import timesupapi.boards.BoardEntryRepo
import timesupapi.boards.BoardEvidenceController
import timesupapi.boards.BoardEvidencePinRepo
import timesupapi.boards.BoardRepo
import timesupapi.boards.BoardShareController
import timesupapi.boards.SavedArticleController
import timesupapi.boards.SavedArticleRepo
import timesupapi.boards.SavedSearchController
import timesupapi.boards.SavedSearchRepo
import timesupapi.clusters.TopicClusterMemberRepo
import timesupapi.clusters.TopicClusterRepo
import timesupapi.corrections.CorrectionController
import timesupapi.corrections.CorrectionService
import timesupapi.discover.SimilarFeedsController
import timesupapi.discover.SimilarFeedsService
import timesupapi.editions.EditionController
import timesupapi.editions.EditionRepo
import timesupapi.editions.EditionService
import timesupapi.facets.FacetController
import timesupapi.facets.FacetService
import timesupapi.feeds.AffinityController
import timesupapi.feeds.AffinityRepo
import timesupapi.feeds.FeedController
import timesupapi.feeds.FeedDeleteController
import timesupapi.feeds.FeedPreviewController
import timesupapi.feeds.FeedPreviewService
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.FeedSyncRepo
import timesupapi.feeds.FolderFeedRepo
import timesupapi.feeds.FolderRepo
import timesupapi.feeds.LibraryController
import timesupapi.feeds.LibraryService
import timesupapi.feeds.MembershipService
import timesupapi.feeds.MigrateController
import timesupapi.feeds.MigrateService
import timesupapi.feeds.SubscriptionRepo
import timesupapi.feeds.SyncController
import timesupapi.feeds.UserRepo
import timesupapi.fetch.ImageProxyController
import timesupapi.fetch.ImageProxyService
import timesupapi.fetch.PageFetcher
import timesupapi.frontpage.FrontPageController
import timesupapi.frontpage.FrontPageService
import timesupapi.ingest.ArticleExtractService
import timesupapi.ingest.IngestService
import timesupapi.ingest.IngestSync
import timesupapi.interests.InterestActionController
import timesupapi.interests.InterestActionLogService
import timesupapi.interests.InterestFlagsService
import timesupapi.interests.InterestReportController
import timesupapi.interests.InterestReportService
import timesupapi.interests.MuteRuleController
import timesupapi.interests.MuteService
import timesupapi.interests.PromotionLaneService
import timesupapi.interests.SourceRepo
import timesupapi.notes.NoteController
import timesupapi.notes.UserNoteRepo
import timesupapi.policy.AuditService
import timesupapi.policy.SourcePolicyService
import timesupapi.poller.FeedPoller
import timesupapi.provenance.ArticleEvidenceRepo
import timesupapi.readingpage.ReadingPageController
import timesupapi.readingpage.ReadingPagePublicController
import timesupapi.readingpage.ReadingPageService
import timesupapi.reddit.RedditController
import timesupapi.reddit.RedditResolver
import timesupapi.scrape.ClientItemsController
import timesupapi.scrape.FeedDiscoveryController
import timesupapi.scrape.FeedDiscoveryService
import timesupapi.scrape.PageScrapeService
import timesupapi.scrape.RawHtmlController
import timesupapi.scrape.ScrapeController
import timesupapi.scrape.ScrapeSourceController
import timesupapi.settings.SettingsController
import timesupapi.settings.UserSettingRepo
import timesupapi.storage.BodyStore
import timesupapi.storage.SnapshotStore
import timesupapi.usage.TrendsController
import timesupapi.usage.TrendsService
import timesupapi.usage.UsageEnabled
import timesupapi.viewsettings.ViewSettingsController
import timesupapi.viewsettings.ViewSettingsService
import timesupapi.webhooks.WebhookFiringService
import timesupapi.webhooks.WebhooksController
import timesupapi.webhooks.WebhooksService
import timesupapi.websub.WebsubService
import timesupapi.websub.WebsubStatusController
import timesupapi.youtube.YoutubeController
import timesupapi.youtube.YoutubeResolver

/**
 * One Spring context for every web slice test in this module that accepts the
 * plain fixture.
 *
 * Spring caches a context per unique configuration. Subclasses must not add
 * `@WebMvcTest`, `@Import`, `@MockitoBean`, `@TestPropertySource` or a nested
 * `@Configuration` of their own, or the cache key changes and each class boots
 * its own context again, which is the dominant test cost here.
 *
 * The fixture is a superset: every controller that a plain slice test needs and
 * the union of the beans those tests mock. `@MockitoBean` mocks are reset after
 * every test method by Spring, so classes sharing the context do not leak stubs
 * into one another.
 */
@WebMvcTest(
    controllers = [
        ActivityPubController::class,
        AiController::class,
        ArticleDetailController::class,
        ArticleExtractController::class,
        ArticleImageController::class,
        ArticleListController::class,
        ArticleWriteController::class,
        HomeController::class,
        AskController::class,
        AtprotocolController::class,
        BoardController::class,
        BoardEntryController::class,
        BoardEntryExportController::class,
        BoardEvidenceController::class,
        BoardShareController::class,
        SavedArticleController::class,
        SavedSearchController::class,
        CorrectionController::class,
        SimilarFeedsController::class,
        EditionController::class,
        FacetController::class,
        AffinityController::class,
        FeedController::class,
        FeedDeleteController::class,
        FeedPreviewController::class,
        LibraryController::class,
        MigrateController::class,
        SyncController::class,
        ImageProxyController::class,
        FrontPageController::class,
        InterestActionController::class,
        InterestReportController::class,
        MuteRuleController::class,
        NoteController::class,
        ApiRootController::class,
        HealthController::class,
        ReadingPageController::class,
        ReadingPagePublicController::class,
        RedditController::class,
        ClientItemsController::class,
        FeedDiscoveryController::class,
        RawHtmlController::class,
        ScrapeController::class,
        ScrapeSourceController::class,
        SettingsController::class,
        TrendsController::class,
        WebhooksController::class,
        WebsubStatusController::class,
        YoutubeController::class,
        ViewSettingsController::class,
    ],
)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class, TransactionConfig::class)
open class WebSliceTestBase {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean lateinit var decoder: JwtDecoder

    @MockitoBean lateinit var users: UserRepo

    @MockitoBean lateinit var articles: ArticleRepo

    @MockitoBean lateinit var states: ArticleStateRepo

    @MockitoBean lateinit var scores: ArticleScoreRepo

    @MockitoBean lateinit var subs: SubscriptionRepo

    @MockitoBean lateinit var sources: SourceRepo

    @MockitoBean lateinit var extract: ArticleExtractService

    @MockitoBean lateinit var activityPubResolver: ActivityPubResolver

    @MockitoBean lateinit var atprotocolResolver: AtprotocolResolver

    @MockitoBean lateinit var redditResolver: RedditResolver

    @MockitoBean lateinit var youtubeResolver: YoutubeResolver

    @MockitoBean lateinit var feeds: FeedRepo

    @MockitoBean lateinit var ingestSync: IngestSync

    @MockitoBean lateinit var ingest: IngestService

    @MockitoBean lateinit var transactionManager: PlatformTransactionManager

    @MockitoBean lateinit var policies: SourcePolicyService

    @MockitoBean lateinit var audit: AuditService

    @MockitoBean lateinit var articleImageService: ArticleImageService

    @MockitoBean lateinit var ai: AiService

    @MockitoBean lateinit var highlights: AiHighlightService

    @MockitoBean lateinit var bodyStore: BodyStore

    @MockitoBean lateinit var listQuery: ArticleListQuery

    @MockitoBean lateinit var affinity: AffinityRepo

    @MockitoBean lateinit var clusterMembers: TopicClusterMemberRepo

    @MockitoBean lateinit var clusters: TopicClusterRepo

    @MockitoBean lateinit var searchMetrics: SearchMetricsRecorder

    @MockitoBean lateinit var homeService: HomeService

    @MockitoBean lateinit var saved: SavedArticleRepo

    @MockitoBean lateinit var snapshots: SnapshotStore

    @MockitoBean lateinit var webhooks: WebhookFiringService

    @MockitoBean lateinit var boards: BoardRepo

    @MockitoBean lateinit var entries: BoardEntryRepo

    @MockitoBean lateinit var pins: BoardEvidencePinRepo

    @MockitoBean lateinit var evidence: ArticleEvidenceRepo

    @MockitoBean lateinit var corrections: CorrectionService

    @MockitoBean lateinit var similarFeedsService: SimilarFeedsService

    @MockitoBean lateinit var editionService: EditionService

    @MockitoBean lateinit var editions: EditionRepo

    @MockitoBean lateinit var facets: FacetService

    @MockitoBean lateinit var frontPage: FrontPageService

    @MockitoBean lateinit var images: ImageProxyService

    @MockitoBean lateinit var notes: UserNoteRepo

    @MockitoBean lateinit var feedPreviewService: FeedPreviewService

    @MockitoBean lateinit var migrate: MigrateService

    @MockitoBean lateinit var poller: FeedPoller

    @MockitoBean lateinit var actions: InterestActionLogService

    @MockitoBean lateinit var folders: FolderRepo

    @MockitoBean lateinit var savedSearches: SavedSearchRepo

    @MockitoBean lateinit var libraryService: LibraryService

    @MockitoBean lateinit var feedDiscoveryService: FeedDiscoveryService

    @MockitoBean lateinit var reports: InterestReportService

    @MockitoBean lateinit var flags: InterestFlagsService

    @MockitoBean lateinit var mutes: MuteService

    @MockitoBean lateinit var lane: PromotionLaneService

    @MockitoBean lateinit var pages: PageFetcher

    @MockitoBean lateinit var pageScrapeService: PageScrapeService

    @MockitoBean lateinit var websubService: WebsubService

    @MockitoBean lateinit var readingPageService: ReadingPageService

    @MockitoBean lateinit var settings: UserSettingRepo

    @MockitoBean lateinit var trendsService: TrendsService

    @MockitoBean lateinit var usageEnabled: UsageEnabled

    @MockitoBean lateinit var webhooksService: WebhooksService

    @MockitoBean lateinit var askService: AskService

    @MockitoBean lateinit var memberships: FolderFeedRepo

    @MockitoBean lateinit var feedSyncRepo: FeedSyncRepo

    @MockitoBean lateinit var membershipService: MembershipService

    @MockitoBean lateinit var viewSettingsService: ViewSettingsService
}
