package siloapi.web

import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import java.sql.Connection
import java.sql.ResultSet
import java.sql.SQLException
import java.sql.Statement
import javax.sql.DataSource
import kotlin.test.Test

class HealthControllerTest {
    private fun mvcFor(ds: DataSource?): MockMvc {
        val provider = object : org.springframework.beans.factory.ObjectProvider<DataSource> {
            override fun getObject(vararg args: Any?): DataSource = error("unused")
            override fun getIfAvailable(): DataSource? = ds
            override fun getIfUnique(): DataSource? = ds
        }
        return MockMvcBuilders.standaloneSetup(HealthController(provider)).build()
    }

    @Test
    fun healthzIsOkWithoutDatabase() {
        val mvc = mvcFor(null)
        mvc.perform(get("/healthz"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.ok").value(true))
        mvc.perform(get("/readyz"))
            .andExpect(status().isServiceUnavailable)
            .andExpect(jsonPath("$.ok").value(false))
    }

    @Test
    fun readyzOkWhenProbeSucceeds() {
        val rs: ResultSet = mock()
        whenever(rs.next()).thenReturn(true)
        val st: Statement = mock()
        whenever(st.executeQuery("SELECT 1")).thenReturn(rs)
        val conn: Connection = mock()
        whenever(conn.createStatement()).thenReturn(st)
        val ds: DataSource = mock()
        whenever(ds.connection).thenReturn(conn)
        mvcFor(ds).perform(get("/readyz"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.ok").value(true))
    }

    @Test
    fun readyzUnavailableWhenProbeThrows() {
        val ds: DataSource = mock()
        whenever(ds.connection).thenThrow(SQLException("down"))
        mvcFor(ds).perform(get("/readyz"))
            .andExpect(status().isServiceUnavailable)
            .andExpect(jsonPath("$.ok").value(false))
    }
}
