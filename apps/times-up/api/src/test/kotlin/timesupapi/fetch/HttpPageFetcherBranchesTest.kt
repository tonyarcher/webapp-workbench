package timesupapi.fetch

import kotlin.test.Test
import kotlin.test.assertFailsWith

class HttpPageFetcherBranchesTest {
    private fun fetcher(handler: (String, Map<String, String>) -> PinnedResponse): HttpPageFetcher =
        HttpPageFetcher(allowLocal = true, transport = FakePinnedTransport(handler))

    @Test
    fun redirectWithoutLocationFails() {
        val fetcher = fetcher { _, _ -> PinnedResponse(302, emptyMap(), ByteArray(0)) }
        assertFailsWith<IllegalStateException> { fetcher.fetchHtml("https://example.com/redir") }
    }

    @Test
    fun redirectChainExceedsLimit() {
        val fetcher = fetcher { url, _ ->
            val next = url.removeSuffix("/").substringAfterLast('/')
            val n = next.removePrefix("r").toIntOrNull() ?: 0
            PinnedResponse(302, mapOf("location" to listOf("/r${n + 1}")), ByteArray(0))
        }
        assertFailsWith<IllegalStateException> { fetcher.fetchHtml("https://example.com/r0") }
    }
}
