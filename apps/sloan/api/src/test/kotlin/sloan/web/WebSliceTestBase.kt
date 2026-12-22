package sloan.web

import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.TestPropertySource
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import sloan.ai.AiConfig
import sloan.ai.AiQuotaService
import sloan.parse.OrderParseProvider
import sloan.persist.UserRepo
import javax.sql.DataSource

/**
 * One Spring context for every web slice test in this module.
 *
 * Spring caches a context per unique configuration. Subclasses must not add
 * `@Import`, `@MockitoBean` or `@TestPropertySource` declarations, or the cache
 * key changes and each class boots its own context again, which is the
 * dominant test cost here.
 */
@WebMvcTest
@Import(TestApiConfig::class, RequestIdFilter::class, SecurityConfig::class, IdentityUser::class)
@TestPropertySource(properties = ["CORS_ALLOWED_ORIGINS=https://cdn.example.com, https://app.example.com"])
abstract class WebSliceTestBase {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var aiConfig: AiConfig

    @MockitoBean
    lateinit var quotas: AiQuotaService

    @MockitoBean
    lateinit var orderParser: OrderParseProvider

    @MockitoBean
    lateinit var dataSource: DataSource
}
