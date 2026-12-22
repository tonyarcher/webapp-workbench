package sloan.web

import org.mockito.kotlin.doReturn
import org.mockito.kotlin.doThrow
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import org.springframework.test.web.servlet.get
import java.sql.Connection
import java.sql.ResultSet
import java.sql.SQLException
import java.sql.Statement
import kotlin.test.Test
import kotlin.test.assertEquals

class HealthControllerTest : WebSliceTestBase() {
    @Test
    fun healthzOkWithoutToken() {
        val response = mvc.get("/healthz").andReturn()
        assertEquals(200, response.response.status)
        assertEquals("""{"ok":true}""", response.response.contentAsString)
    }

    @Test
    fun readyzOkWhenReachable() {
        val rs = mock<ResultSet> { on { next() } doReturn true }
        val st = mock<Statement> { on { executeQuery("SELECT 1") } doReturn rs }
        val conn = mock<Connection> { on { createStatement() } doReturn st }
        whenever(dataSource.connection).doReturn(conn)
        val response = mvc.get("/readyz").andReturn()
        assertEquals(200, response.response.status)
        assertEquals("""{"ok":true}""", response.response.contentAsString)
    }

    @Test
    fun readyzDownWhenBroken() {
        whenever(dataSource.connection).doThrow(SQLException("down"))
        val response = mvc.get("/readyz").andReturn()
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE.value(), response.response.status)
        assertEquals("""{"ok":false}""", response.response.contentAsString)
    }
}
