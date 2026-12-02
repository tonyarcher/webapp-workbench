package timesupapi.bundles

import org.hamcrest.Matchers
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.FolderFeedRepo
import timesupapi.feeds.FolderRepo
import timesupapi.feeds.OpmlImportService
import timesupapi.feeds.SubscriptionEntity
import timesupapi.feeds.SubscriptionRepo
import timesupapi.feeds.UserEntity
import timesupapi.feeds.UserRepo
import timesupapi.ingest.IngestSync
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import java.util.UUID

private fun bundleJwt(sub: String): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", sub)
    .claim("preferred_username", "alice")
    .claim("aud", listOf("times-up"))
    .build()

@WebMvcTest(BundleController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class, OpmlImportService::class)
class BundleControllerTest {
    @Autowired lateinit var mvc: MockMvc

    @MockitoBean lateinit var decoder: JwtDecoder

    @MockitoBean lateinit var users: UserRepo

    @MockitoBean lateinit var folders: FolderRepo

    @MockitoBean lateinit var feeds: FeedRepo

    @MockitoBean lateinit var memberships: FolderFeedRepo

    @MockitoBean lateinit var sync: IngestSync

    @MockitoBean lateinit var subs: SubscriptionRepo

    private fun stubAuth(uid: UUID) {
        whenever(decoder.decode(any())).thenReturn(bundleJwt("u1"))
        whenever(users.findBySubject("u1")).thenReturn(
            UserEntity(id = uid, label = "identity", subject = "u1", username = "alice"),
        )
    }

    private fun stubImport(uid: UUID) {
        whenever(folders.findByUserIdOrderBySortOrderAscCreatedAtAsc(uid)).thenReturn(emptyList())
        whenever(folders.saveAll(any<List<timesupapi.feeds.FolderEntity>>())).thenAnswer { inv ->
            inv.getArgument<List<timesupapi.feeds.FolderEntity>>(0).onEach {
                if (it.id ==
                    null
                ) {
                    it.id = UUID.randomUUID()
                }
            }
        }
        whenever(feeds.findByXmlUrlIn(any())).thenReturn(emptyList())
        whenever(feeds.saveAll(any<List<FeedEntity>>())).thenAnswer { inv ->
            inv.getArgument<List<FeedEntity>>(0).onEach { if (it.id == null) it.id = UUID.randomUUID() }
        }
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(emptyList())
        whenever(memberships.findByFolderIdIn(any())).thenReturn(emptyList())
    }

    @Test
    fun catalogListsBundlesWithPreviewFeeds() {
        val uid = UUID.randomUUID()
        stubAuth(uid)
        mvc.get("/bundles") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.bundles.length()") { value(Matchers.greaterThanOrEqualTo(3)) }
            jsonPath("$.bundles[0].id") { isNotEmpty() }
            jsonPath("$.bundles[0].title") { isNotEmpty() }
            jsonPath("$.bundles[0].updateNotes") { isNotEmpty() }
            jsonPath("$.bundles[0].feeds.length()") { value(Matchers.greaterThanOrEqualTo(3)) }
            jsonPath("$.bundles[0].feeds[0].xmlUrl") { isNotEmpty() }
        }
    }

    @Test
    fun opmlForBundleIsImportableXml() {
        val uid = UUID.randomUUID()
        stubAuth(uid)
        val bundle = BundleCatalog.all.first()
        mvc.get("/bundles/${bundle.id}/opml") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            content { contentTypeCompatibleWith(MediaType.TEXT_XML) }
            content { string(Matchers.containsString("<opml version=\"2.0\">")) }
            content { string(Matchers.containsString("xmlUrl=\"" + bundle.feeds.first().xmlUrl + "\"")) }
        }
    }

    @Test
    fun importSubscribesFeedsFromBundle() {
        val uid = UUID.randomUUID()
        stubAuth(uid)
        stubImport(uid)
        val bundle = BundleCatalog.all.first()
        mvc.post("/bundles/${bundle.id}/import") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.addedFeeds") { value(bundle.feeds.size) }
            jsonPath("$.subscribedFeeds") { value(bundle.feeds.size) }
            jsonPath("$.skippedFeeds") { value(0) }
        }
    }

    @Test
    fun unknownBundleReturns404() {
        val uid = UUID.randomUUID()
        stubAuth(uid)
        mvc.get("/bundles/nope") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect { status { isNotFound() } }
    }

    @Test
    fun unknownBundleOpmlReturns404() {
        val uid = UUID.randomUUID()
        stubAuth(uid)
        mvc.get("/bundles/nope/opml") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect { status { isNotFound() } }
    }

    @Test
    fun unknownBundleImportReturns404() {
        val uid = UUID.randomUUID()
        stubAuth(uid)
        mvc.post("/bundles/nope/import") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect { status { isNotFound() } }
    }
}
