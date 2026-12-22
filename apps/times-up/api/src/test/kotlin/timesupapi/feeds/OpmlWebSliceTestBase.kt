package timesupapi.feeds

import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import timesupapi.bundles.BundleController
import timesupapi.ingest.IngestSync
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig

/**
 * One Spring context for the web slice tests that run against the real
 * `OpmlImportService`.
 *
 * That service pulls the OPML row graph (folders, feeds, memberships, sync rows)
 * into the context as real beans, so these tests cannot share the plain
 * [timesupapi.platform.WebSliceTestBase] fixture that mocks those repos.
 * Subclasses must not add `@WebMvcTest`, `@Import`, `@MockitoBean` or
 * `@TestPropertySource` of their own, or the cache key changes.
 */
@WebMvcTest(controllers = [BundleController::class, OpmlController::class])
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class, OpmlImportService::class)
open class OpmlWebSliceTestBase {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean lateinit var decoder: JwtDecoder

    @MockitoBean lateinit var users: UserRepo

    @MockitoBean lateinit var folders: FolderRepo

    @MockitoBean lateinit var feeds: FeedRepo

    @MockitoBean lateinit var memberships: FolderFeedRepo

    @MockitoBean lateinit var sync: IngestSync

    @MockitoBean lateinit var subs: SubscriptionRepo
}
