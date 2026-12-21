package siloapi.web

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.io.PrintWriter
import java.io.StringWriter
import kotlin.test.assertEquals

class SiloRateLimitFilterTest {
    @Test
    fun `returns 429 after limit`() {
        val filter = SiloRateLimitFilter()
        filter.limitPerMinute = 2
        val chain: FilterChain = mock()

        repeat(2) {
            val req: HttpServletRequest = mock()
            val res: HttpServletResponse = mock()
            whenever(req.requestURI).thenReturn("/articles/picks")
            whenever(req.getHeader("X-Silo-Token")).thenReturn("t")
            filter.doFilter(req, res, chain)
        }

        val req: HttpServletRequest = mock()
        val res: HttpServletResponse = mock()
        val body = StringWriter()
        whenever(req.requestURI).thenReturn("/articles/picks")
        whenever(req.getHeader("X-Silo-Token")).thenReturn("t")
        whenever(res.writer).thenReturn(PrintWriter(body))
        filter.doFilter(req, res, chain)

        verify(res).status = 429
        verify(res).setHeader("Retry-After", "60")
        verify(chain, org.mockito.kotlin.times(2)).doFilter(any(), any())
    }

    @Test
    fun `exempts health endpoints`() {
        val filter = SiloRateLimitFilter()
        filter.limitPerMinute = 0
        val chain: FilterChain = mock()
        val req: HttpServletRequest = mock()
        val res: HttpServletResponse = mock()
        whenever(req.requestURI).thenReturn("/healthz")
        filter.doFilter(req, res, chain)
        verify(chain).doFilter(req, res)
        verify(res, never()).status = 429
    }
}
