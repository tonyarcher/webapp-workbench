package userapi.web

import jakarta.servlet.http.HttpServletRequest
import org.mockito.kotlin.mock
import org.springframework.http.HttpStatus
import userapi.accounts.AccountServices
import userapi.http.PlainHasher
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class ProfileMetaControllerTest {
    @Test
    fun updateWithoutStoreIsUnavailable() {
        val services = AccountServices(
            store = null,
            hasher = PlainHasher(),
            limiter = testLimiter(limit = 100),
            clock = Clock.fixed(Instant.EPOCH, ZoneOffset.UTC),
        )
        val controller = ProfileMetaController(services)
        val error = assertFailsWith<ApiException> {
            controller.updateMeta(MetaUpdateBody(appsFilter = "x"), mock<HttpServletRequest>())
        }
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE.value(), error.status.value())
    }
}
