package siloapi.web

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.io.PrintWriter
import java.io.StringWriter
import kotlin.test.assertTrue

class SiloRateLimitFilterTest {
    @Test
    fun `returns 429 after limit`() {
        val filter = SiloRateLimitFilter()
        filter.limitPerMinute = 1
        val chain: FilterChain = mock()

        val req1: HttpServletRequest = mock()
        val res1: HttpServletResponse = mock()
        whenever(req1.requestURI).thenReturn("/articles/picks")
        whenever(req1.getHeader("X-Silo-Token")).thenReturn("t")
        filter.doFilter(req1, res1, chain)

        val req2: HttpServletRequest = mock()
        val res2: HttpServletResponse = mock()
        val body = StringWriter()
        whenever(req2.requestURI).thenReturn("/articles/picks")
        whenever(req2.getHeader("X-Silo-Token")).thenReturn("t")
        whenever(res2.writer).thenReturn(PrintWriter(body))
        filter.doFilter(req2, res2, chain)

        verify(res2).status = 429
        assertTrue(body.toString().contains("rate limited"))
    }
}
