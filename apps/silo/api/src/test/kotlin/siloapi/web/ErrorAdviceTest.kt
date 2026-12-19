package siloapi.web

import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import kotlin.test.Test
import kotlin.test.assertEquals

class ErrorAdviceTest {
    @Test
    fun missingAndBadJsonAndGenericEnvelopes() {
        val advice = ErrorAdvice()
        assertEquals(404, advice.handleMissing().statusCode.value())
        assertEquals("not found", advice.handleMissing().body?.error)
        assertEquals(400, advice.handleBadJson().statusCode.value())
        assertEquals("Invalid JSON", advice.handleBadJson().body?.error)
        val missing = advice.handleBadParam()
        assertEquals(400, missing.statusCode.value())
        assertEquals("invalid request", missing.body?.error)
        assertEquals(500, advice.handleOther(IllegalStateException("boom")).statusCode.value())
        assertEquals("internal error", advice.handleOther(IllegalStateException("boom")).body?.error)
    }

    @Test
    fun nullMessageFallsBack() {
        val err: ApiException = mock()
        whenever(err.message).thenReturn(null)
        whenever(err.status).thenReturn(HttpStatus.BAD_REQUEST)
        val response = ErrorAdvice().handleApi(err)
        assertEquals("error", response.body?.error)
    }
}
