package eightballapi.web

import eightballapi.persist.UserRepo
import eightballapi.persist.UserSettingsRepo
import eightballapi.wire.JevRankService
import eightballapi.wire.SiloSignalService
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc

/**
 * One Spring context for every web slice test in this module.
 *
 * Spring caches a context per unique configuration. Subclasses must not add
 * `@Import` or `@MockitoBean` declarations, or the cache key changes and each
 * class boots its own context again, which is the dominant test cost here.
 */
@WebMvcTest
@Import(SecurityConfig::class, IdentityUser::class)
abstract class WebSliceTestBase {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var settingsRepo: UserSettingsRepo

    @MockitoBean
    lateinit var ranker: JevRankService

    @MockitoBean
    lateinit var siloSignals: SiloSignalService
}
