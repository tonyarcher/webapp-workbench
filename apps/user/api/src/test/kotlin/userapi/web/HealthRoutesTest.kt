package userapi.web
import org.mockito.kotlin.doReturn
import org.mockito.kotlin.doThrow
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import java.sql.Connection
import java.sql.ResultSet
import java.sql.SQLException
import java.sql.Statement
import kotlin.test.Test
import kotlin.test.assertEquals

class HealthRoutesTest : WebSliceTestBase() {

    @Test
    fun healthzOk() {
        val response = mvc.perform(get("/healthz")).andReturn().response
        assertEquals(200, response.status)
        assertEquals("""{"ok":true}""", response.contentAsString)
    }

    @Test
    fun readyzOkWhenDatabaseReachable() {
        val rs = mock<ResultSet> { on { next() } doReturn true }
        val st = mock<Statement> { on { executeQuery("SELECT 1") } doReturn rs }
        val conn = mock<Connection> { on { createStatement() } doReturn st }
        whenever(dataSource.connection).doReturn(conn)
        val response = mvc.perform(get("/readyz")).andReturn().response
        assertEquals(200, response.status)
        assertEquals("""{"ok":true}""", response.contentAsString)
    }

    @Test
    fun readyzUnavailableWhenDatabaseDown() {
        whenever(dataSource.connection).doThrow(SQLException("down"))
        val response = mvc.perform(get("/readyz")).andReturn().response
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE.value(), response.status)
        assertEquals("""{"ok":false}""", response.contentAsString)
    }

    @Test
    fun echoesRequestId() {
        val response = mvc.perform(get("/healthz").header("X-Request-ID", "req-1")).andReturn().response
        assertEquals("req-1", response.getHeader("X-Request-ID"))
    }

    @Test
    fun traceparentPropagates() {
        val response = mvc.perform(
            get("/healthz").header(
                "traceparent",
                "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
            ),
        ).andReturn().response
        assertEquals(200, response.status)
        assertEquals("4bf92f3577b34da6a3ce929d0e0e4736", response.getHeader("X-Request-ID"))
    }
}
