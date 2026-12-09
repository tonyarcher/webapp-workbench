package timesupapi.fetch

import kotlin.test.Test
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class HttpPageFetcherMoreTest {
    @Test
    fun wrapsConnectionFailure() {
        val transport = FakePinnedTransport { _, _ -> throw java.io.IOException("Connection refused") }
        val fetcher = HttpPageFetcher(allowLocal = true, transport = transport)
        assertFailsWith<IllegalStateException> { fetcher.fetchHtml("https://example.com/x") }
    }

    @Test
    fun rejectsTooLargeBody() {
        val transport = FakePinnedTransport { _, _ -> throw BodyTooLargeException() }
        val fetcher = HttpPageFetcher(allowLocal = true, transport = transport)
        val err = assertFailsWith<IllegalStateException> { fetcher.fetchHtml("https://example.com/big") }
        assertTrue(err.message?.contains("too large") == true)
    }
}
