package timesupapi.interests

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest
import org.springframework.context.annotation.Import
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import timesupapi.feeds.UserEntity
import timesupapi.feeds.UserRepo
import timesupapi.platform.ApiException
import timesupapi.platform.IdentityUser
import timesupapi.platform.RequestIdFilter
import timesupapi.platform.SecurityConfig
import java.util.UUID

private fun reportJwt(): Jwt = Jwt.withTokenValue("tok")
    .header("alg", "RS256")
    .claim("sub", "u1")
    .claim("aud", listOf("times-up"))
    .build()

@WebMvcTest(InterestReportController::class)
@Import(SecurityConfig::class, RequestIdFilter::class, IdentityUser::class)
class InterestReportControllerTest {
    @Autowired
    lateinit var mvc: MockMvc

    @MockitoBean
    lateinit var decoder: JwtDecoder

    @MockitoBean
    lateinit var users: UserRepo

    @MockitoBean
    lateinit var reports: InterestReportService

    @MockitoBean
    lateinit var flags: InterestFlagsService

    @Test
    fun `json and text reports require auth and the api version`() {
        val userId = auth()
        val report = report()
        whenever(reports.report(userId)).thenReturn(report)
        whenever(reports.text(report)).thenReturn("version\t1\n")

        mvc.get("/interests/report") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            jsonPath("$.version") { value(1) }
            jsonPath("$.rows.length()") { value(1) }
        }
        mvc.get("/interests/report.txt") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
        }.andExpect {
            status { isOk() }
            content { contentTypeCompatibleWith(MediaType.TEXT_PLAIN) }
        }
        mvc.get("/interests/report") {
            header("Authorization", "Bearer good")
        }.andExpect { status { isNotFound() } }
    }

    @Test
    fun `report import returns the applied count`() {
        val userId = auth()
        val report = report()
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(reports.import(userId, report, false)).thenReturn(InterestReportImportResult(1, emptyList()))
        val payload = com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(report)

        mvc.post("/interests/import/report") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = payload
        }.andExpect {
            status { isOk() }
            jsonPath("$.imported") { value(1) }
        }
        verify(reports).import(userId, report, false)
    }

    @Test
    fun `report import exposes conflicts without overwriting them`() {
        val userId = auth()
        val report = report()
        val conflict = InterestImportConflict("TOPIC", "energy", "Local energy", "local edits")
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(reports.import(userId, report, false)).thenReturn(InterestReportImportResult(0, listOf(conflict)))
        val payload = com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(report)

        mvc.post("/interests/import/report") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = payload
        }.andExpect {
            status { isOk() }
            jsonPath("$.imported") { value(0) }
            jsonPath("$.conflicts[0].label") { value("Local energy") }
            jsonPath("$.conflicts[0].reason") { value("local edits") }
        }
    }

    @Test
    fun `explicit overwrite reaches the report service`() {
        val userId = auth()
        val report = report()
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(reports.import(userId, report, true)).thenReturn(InterestReportImportResult(1, emptyList()))
        val payload = com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(report)

        mvc.post("/interests/import/report?overwrite=true") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = payload
        }.andExpect { status { isOk() } }
        verify(reports).import(userId, report, true)
    }

    @Test
    fun `unsupported report version uses the error envelope`() {
        val userId = auth()
        val report = report().copy(version = 2)
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        whenever(
            reports.import(userId, report, false),
        ).thenThrow(ApiException(HttpStatus.BAD_REQUEST, "unsupported version"))
        val payload = com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(report)

        mvc.post("/interests/import/report") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = payload
        }.andExpect {
            status { isBadRequest() }
            jsonPath("$.error") { value("unsupported version") }
        }
    }

    @Test
    fun `disabled interest imports stay hidden`() {
        auth()
        whenever(flags.flags()).thenReturn(InterestFlags(false, true, true, true))
        val payload = com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(report())

        mvc.post("/interests/import/report") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer good")
            contentType = MediaType.APPLICATION_JSON
            content = payload
        }.andExpect { status { isNotFound() } }
        verifyNoInteractions(reports)
    }

    private fun auth(): UUID {
        val userId = UUID.randomUUID()
        whenever(decoder.decode(any())).thenReturn(reportJwt())
        whenever(users.findBySubject("u1")).thenReturn(UserEntity(id = userId, subject = "u1"))
        return userId
    }

    private fun report() = InterestImportReport(
        generatedAt = 1,
        rows = listOf(InterestReportRow("TOPIC", "Energy", "energy", "accepted", "import", 1.0)),
    )
}
