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
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

/** Records requests, answers canned listings, and serves queued token responses. */
private class FakeTransport(
    private val handler: (url: String, headers: Map<String, String>) -> PinnedResponse,
    private val tokenBodies: List<String> = listOf("""{"access_token":"tok1","expires_in":3600}"""),
) : PinnedTransport {
    var posts = 0
    val getHeaders = mutableListOf<Map<String, String>>()

    override fun get(
        url: String,
        resolver: PublicDnsResolver,
        timeoutMs: Long,
        headers: Map<String, String>,
        maxBytes: Int,
    ): PinnedResponse {
        getHeaders.add(headers)
        return handler(url, headers)
    }

    override fun post(
        url: String,
        resolver: PublicDnsResolver,
        timeoutMs: Long,
        headers: Map<String, String>,
        body: ByteArray,
        maxBytes: Int,
        contentType: String,
    ): PinnedResponse {
        posts++
        lastPostHeaders = headers
        lastPostContentType = contentType
        return fakeResponse(200, tokenBodies.getOrElse(posts - 1) { tokenBodies.last() }.toByteArray())
    }

    var lastPostHeaders: Map<String, String> = emptyMap()
    var lastPostContentType: String? = null
}

private const val DID = "did:plc:alice123"
private val PROFILE_JSON = """
    {"did":"did:plc:alice123","handle":"alice.bsky.social","displayName":"Alice A",
    "avatar":"https://cdn.bsky.app/avatar.jpg"}
""".trimIndent()
private const val RESOLVE_URL =
    "https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=alice.bsky.social"
private const val PROFILE_URL =
    "https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=did%3Aplc%3Aalice123"

class RedditTokenClientTest {
    private fun client(transport: FakeTransport, nowMs: () -> Long = { 0L }, withCreds: Boolean = true) =
        PinnedRedditClient(
            allowLocal = true,
            transport = transport,
            clientId = if (withCreds) "cid" else null,
            clientSecret = if (withCreds) "secret" else null,
            userAgent = "test-agent",
            nowMs = nowMs,
        )

    @Test
    fun noCredentialsFailsFastWithoutTransport() {
        var gets = 0
        val transport = FakeTransport({ _, _ ->
            gets++
            fakeResponse(200, "{}".toByteArray())
        })
        val err = assertFailsWith<IllegalStateException> {
            client(transport, withCreds = false).getJson("https://www.reddit.com/r/x/hot.json")
        }
        assertEquals(REDDIT_NOT_CONFIGURED, err.message)
        assertEquals(0, gets)
        assertEquals(0, transport.posts)
    }

    @Test
    fun tokenIsUsedAndCached() {
        val transport = FakeTransport({ _, headers ->
            assertEquals("Bearer tok1", headers["Authorization"])
            fakeResponse(200, "{}".toByteArray())
        })
        val c = client(transport)
        c.getJson("https://www.reddit.com/r/x/hot.json?raw_json=1")
        c.getJson("https://www.reddit.com/r/x/hot.json?raw_json=1")
        assertEquals(1, transport.posts)
        assertEquals("Basic Y2lkOnNlY3JldA==", transport.lastPostHeaders["Authorization"])
    }

    @Test
    fun expiredTokenIsRefreshed() {
        var now = 0L
        val transport = FakeTransport(
            { _, _ -> fakeResponse(200, "{}".toByteArray()) },
            tokenBodies = listOf(
                """{"access_token":"tok1","expires_in":3600}""",
                """{"access_token":"tok2","expires_in":3600}""",
            ),
        )
        val c = client(transport, nowMs = { now })
        c.getJson("https://www.reddit.com/r/x/hot.json")
        now = 3_700_000L
        c.getJson("https://www.reddit.com/r/x/hot.json")
        assertEquals(2, transport.posts)
        assertEquals("Bearer tok2", transport.getHeaders[1]["Authorization"])
    }

    @Test
    fun unauthorizedRefreshesTokenOnceAndRetries() {
        var gets = 0
        val transport = FakeTransport(
            { _, headers ->
                gets++
                if (headers["Authorization"] ==
                    "Bearer tok1"
                ) {
                    fakeResponse(401)
                } else {
                    fakeResponse(200, "{}".toByteArray())
                }
            },
            tokenBodies = listOf(
                """{"access_token":"tok1","expires_in":3600}""",
                """{"access_token":"tok2","expires_in":3600}""",
            ),
        )
        val body = client(transport).getJson("https://www.reddit.com/r/x/hot.json")
        assertEquals("{}", body)
        assertEquals(2, transport.posts)
        assertEquals(2, gets)
    }
}

class RedditResolverTest {
    private val client: RedditClient = mock()
    private val resolver = RedditResolver(client)

    private fun stubAbout(url: String, body: String) {
        whenever(client.getJson(url)).thenReturn(body)
    }

    @Test
    fun subredditAboutParses() {
        stubAbout(
            "https://www.reddit.com/r/programming/about.json?raw_json=1",
            """{"kind":"t5","data":{"display_name":"programming","title":"Programming","icon_img":"https://styles.redditmedia.com/icon.png?width=256","url":"/r/programming/"}}""",
        )
        val source = resolver.resolve("r/programming")
        assertEquals("subreddit", source.kind)
        assertEquals("programming", source.name)
        assertEquals("Programming", source.title)
        assertEquals("https://styles.redditmedia.com/icon.png", source.iconUrl)
    }

    @Test
    fun userAboutParsesNestedSubreddit() {
        stubAbout(
            "https://www.reddit.com/user/spez/about.json?raw_json=1",
            """{"kind":"t2","data":{"name":"spez","subreddit":{"title":"spez","icon_img":"https://styles.redditmedia.com/u.png","display_name":"u_spez"}}}""",
        )
        val source = resolver.resolve("u/spez")
        assertEquals("user", source.kind)
        assertEquals("spez", source.name)
        assertEquals("spez", source.title)
        assertEquals("https://styles.redditmedia.com/u.png", source.iconUrl)
        assertEquals("https://www.reddit.com/user/spez/", source.url)
    }

    @Test
    fun missingCredentialsMapServiceUnavailable() {
        whenever(client.getJson(any())).thenThrow(IllegalStateException(REDDIT_NOT_CONFIGURED))
        val err = assertFailsWith<ApiException> { resolver.resolve("r/programming") }
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, err.status)
    }

    @Test
    fun upstream404MapsNotFound() {
        whenever(client.getJson(any())).thenThrow(IllegalStateException("HTTP 404"))
        val err = assertFailsWith<ApiException> { resolver.resolve("r/programming") }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun upstream500MapsBadGateway() {
        whenever(client.getJson(any())).thenThrow(IllegalStateException("HTTP 500"))
        val err = assertFailsWith<ApiException> { resolver.resolve("r/programming") }
        assertEquals(HttpStatus.BAD_GATEWAY, err.status)
        assertEquals("HTTP 500", err.message)
    }

    @Test
    fun nonJsonAboutIsBadGateway() {
        whenever(client.getJson(any())).thenReturn("nope")
        val err = assertFailsWith<ApiException> { resolver.resolve("r/programming") }
        assertEquals(HttpStatus.BAD_GATEWAY, err.status)
    }

    @Test
    fun subredditWithoutTitleFallsBackToName() {
        val doc = """{"data":{"display_name":"programming"}}"""
        assertEquals("r/programming", parseAbout(RedditTarget.Subreddit("programming"), doc).title)
        assertNull(parseAbout(RedditTarget.Subreddit("programming"), doc).iconUrl)
    }
}
