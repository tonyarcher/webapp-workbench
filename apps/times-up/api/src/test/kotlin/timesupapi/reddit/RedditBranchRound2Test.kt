package timesupapi.reddit

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.fetch.PinnedResponse
import timesupapi.fetch.PinnedTransport
import timesupapi.fetch.PublicDnsResolver
import timesupapi.fetch.fakeResponse
import timesupapi.platform.ApiException
import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

private class BranchTransport(
    private val tokenStatus: Int = 200,
    private val tokenBody: String = """{"access_token":"tok","expires_in":3600}""",
    private val getHandler: (Map<String, String>) -> PinnedResponse = { fakeResponse(200, "{}".toByteArray()) },
) : PinnedTransport {
    override fun get(
        url: String,
        resolver: PublicDnsResolver,
        timeoutMs: Long,
        headers: Map<String, String>,
        maxBytes: Int,
    ): PinnedResponse = getHandler(headers)

    override fun post(
        url: String,
        resolver: PublicDnsResolver,
        timeoutMs: Long,
        headers: Map<String, String>,
        body: ByteArray,
        maxBytes: Int,
        contentType: String,
    ): PinnedResponse = fakeResponse(tokenStatus, tokenBody.toByteArray())
}

class RedditTargetBranchTest {
    @Test
    fun urlVariants() {
        assertEquals(
            "programming",
            (parseRedditInput("HTTPS://OLD.REDDIT.COM/r/programming/comments/x/") as RedditTarget.Subreddit).name,
        )
        assertEquals("spez", (parseRedditInput("https://www.reddit.com/u/spez/") as RedditTarget.User).name)
        assertEquals("spez", (parseRedditInput("https://reddit.com/user/spez") as RedditTarget.User).name)
        assertFailsBadRequest("https://www.reddit.com/")
        assertFailsBadRequest("https://www.reddit.com/r/")
        assertFailsBadRequest("https://www.reddit.com/u/")
        assertFailsBadRequest("https://www.reddit.com/wiki/index")
        assertFailsBadRequest("https://notreddit.com/r/programming")
        assertFailsBadRequest("https://reddit.com.evil.com/r/programming")
        assertFailsBadRequest("http://[invalid")
    }

    private fun assertFailsBadRequest(input: String) {
        assertFailsWith<ApiException> { parseRedditInput(input) }
    }

    @Test
    fun bareAndPrefixedVariants() {
        assertEquals("abc", (parseRedditInput("  abc  ") as RedditTarget.Subreddit).name)
        assertEquals("abc", (parseRedditInput("/r/abc/") as RedditTarget.Subreddit).name)
        assertEquals("a-b_c", (parseRedditInput("u/a-b_c") as RedditTarget.User).name)
        assertFailsWith<ApiException> { parseRedditInput(null) }
        assertFailsWith<ApiException> { parseRedditInput("   ") }
        assertFailsWith<ApiException> { parseRedditInput("r/ab") }
        assertFailsWith<ApiException> { parseRedditInput("r/has-dash") }
        assertFailsWith<ApiException> { parseRedditInput("u/has space") }
        assertFailsWith<ApiException> { parseRedditInput("x".repeat(22)) }
        assertFailsWith<ApiException> { parseRedditInput("u/" + "x".repeat(21)) }
    }

    @Test
    fun listingAndProfileUrls() {
        assertTrue(listingUrl(RedditTarget.Subreddit("abc")).contains("/r/abc/hot.json"))
        assertTrue(listingUrl(RedditTarget.User("abc")).contains("/user/abc/hot.json"))
        assertEquals("https://www.reddit.com/r/abc/", profileUrl(RedditTarget.Subreddit("abc")))
        assertEquals("https://www.reddit.com/user/abc/", profileUrl(RedditTarget.User("abc")))
        assertEquals("subreddit", kindOf(RedditTarget.Subreddit("abc")))
        assertEquals("user", kindOf(RedditTarget.User("abc")))
    }
}

class RedditAboutBranchTest {
    @Test
    fun subredditWithoutWrapperOrTitle() {
        val source = parseAbout(RedditTarget.Subreddit("abc"), """{"title":"  "}""")
        assertEquals("r/abc", source.title)
        assertNull(source.iconUrl)
    }

    @Test
    fun communityIconFallbackAndQueryStripped() {
        val body = """{"data":{"title":"T","community_icon":"https://x/i.png?w=1"}}"""
        assertEquals("https://x/i.png", parseAbout(RedditTarget.Subreddit("abc"), body).iconUrl)
    }

    @Test
    fun invalidIconUrlsFallThrough() {
        val body = """{"data":{"title":"T","icon_img":"javascript:x","community_icon":"https://x/i.png"}}"""
        assertEquals("https://x/i.png", parseAbout(RedditTarget.Subreddit("abc"), body).iconUrl)
        val both = """{"data":{"title":"T","icon_img":"javascript:x","community_icon":"javascript:y"}}"""
        assertNull(parseAbout(RedditTarget.Subreddit("abc"), both).iconUrl)
    }

    @Test
    fun userWithoutSubredditObject() {
        val source = parseAbout(RedditTarget.User("spez"), """{"data":{"name":"spez"}}""")
        assertEquals("u/spez", source.title)
        assertNull(source.iconUrl)
    }

    @Test
    fun nonObjectBodiesRejected() {
        assertFailsWith<ApiException> { parseAbout(RedditTarget.Subreddit("abc"), "[1,2]") }
        assertFailsWith<ApiException> { parseAbout(RedditTarget.Subreddit("abc"), "not json") }
    }

    @Test
    fun resolverErrorMapping() {
        val client: RedditClient = mock()
        val resolver = RedditResolver(client)
        whenever(client.getJson(any())).thenThrow(IllegalStateException("HTTP 404"))
        assertEquals(HttpStatus.NOT_FOUND, assertFailsWith<ApiException> { resolver.resolve("r/abc") }.status)
        whenever(client.getJson(any())).thenThrow(IllegalStateException("HTTP 503"))
        assertEquals(HttpStatus.BAD_GATEWAY, assertFailsWith<ApiException> { resolver.resolve("r/abc") }.status)
        whenever(client.getJson(any())).thenThrow(IllegalArgumentException("bad"))
        assertEquals(HttpStatus.BAD_REQUEST, assertFailsWith<ApiException> { resolver.resolve("r/abc") }.status)
        whenever(client.getJson(any())).thenThrow(IllegalStateException(REDDIT_NOT_CONFIGURED))
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, assertFailsWith<ApiException> { resolver.resolve("r/abc") }.status)
    }

    @Test
    fun cappedTruncatesLongMessages() {
        assertEquals(120, capped("x".repeat(500)).length)
        assertEquals("short", capped("short"))
    }
}

class RedditClientBranchTest {
    private fun client(transport: PinnedTransport) =
        PinnedRedditClient(allowLocal = true, transport = transport, clientId = "cid", clientSecret = "sec", nowMs = {
            0L
        })

    @Test
    fun badTokenBodiesRejected() {
        assertFailsWith<IllegalStateException> { client(BranchTransport(tokenBody = "nope")).getJson("https://x") }
        assertFailsWith<IllegalStateException> {
            client(BranchTransport(tokenBody = """{"expires_in":5}""")).getJson("https://x")
        }
        assertFailsWith<IllegalStateException> {
            client(BranchTransport(tokenBody = """{"access_token":" "}""")).getJson("https://x")
        }
    }

    @Test
    fun tokenHttpErrorAndMissingExpiry() {
        val err =
            assertFailsWith<IllegalStateException> { client(BranchTransport(tokenStatus = 500)).getJson("https://x") }
        assertEquals("HTTP 500", err.message)
        val ok = BranchTransport(tokenBody = """{"access_token":"tok"}""") { fakeResponse(200, "ok".toByteArray()) }
        assertEquals("ok", client(ok).getJson("https://x"))
    }

    @Test
    fun fetchIoErrorsWrap() {
        val timeout = BranchTransport { throw IOException("connect timed out") }
        assertEquals(
            "Request timed out",
            assertFailsWith<IllegalStateException> {
                client(timeout).getJson("https://x")
            }.message,
        )
        val other = BranchTransport { throw IOException("boom") }
        assertEquals("boom", assertFailsWith<IllegalStateException> { client(other).getJson("https://x") }.message)
        val tokenIo = object : PinnedTransport {
            override fun get(
                url: String,
                resolver: PublicDnsResolver,
                timeoutMs: Long,
                headers: Map<String, String>,
                maxBytes: Int,
            ): PinnedResponse = fakeResponse(200, "ok".toByteArray())
            override fun post(
                url: String,
                resolver: PublicDnsResolver,
                timeoutMs: Long,
                headers: Map<String, String>,
                body: ByteArray,
                maxBytes: Int,
                contentType: String,
            ): PinnedResponse = throw IOException("dial failed")
        }
        assertEquals(
            "dial failed",
            assertFailsWith<IllegalStateException> {
                client(tokenIo).getJson("https://x")
            }.message,
        )
    }
}

class RedditNormalizeEdgeTest {
    private val now = 1_790_000_000_000L

    @Test
    fun malformedPagesYieldEmpty() {
        assertEquals(0, normalizeListing("nope", now).size)
        assertEquals(0, normalizeListing("[1,2]", now).size)
        assertEquals(0, normalizeListing("""{"data":{}}""", now).size)
        assertEquals(0, normalizeListing("""{"data":{"children":[1,"x"]}}""", now).size)
        assertEquals(0, normalizeListing("""{"data":{"children":[{"data":{"title":"T"}}]}}""", now).size)
        assertEquals(
            0,
            normalizeListing(
                """{"data":{"children":[{"data":{"title":"T","permalink":"https://x","name":"t3_1"}}]}}""",
                now,
            ).size,
        )
    }

    @Test
    fun previewVariants() {
        val noSource =
            """{"data":{"children":[{"kind":"t3","data":{"id":"a","name":"t3_a","title":"T","""" +
                """permalink":"/r/x/1","thumbnail":"self","preview":{"images":[]}}}]}}"""
        assertNull(normalizeListing(noSource, now)[0].media)
        val badSource =
            """{"data":{"children":[{"kind":"t3","data":{"id":"a","name":"t3_a","title":"T","""" +
                """permalink":"/r/x/1","thumbnail":"self","""" +
                """preview":{"images":[{"source":{"url":"javascript:x"}}]}}}]}}"""
        assertNull(normalizeListing(badSource, now)[0].media)
    }
}
