package timesupapi.silo

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import timesupapi.articles.ArticleEntity
import timesupapi.feeds.FeedEntity
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Instant
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class HttpSiloMirrorTest {
    private class Capture {
        var body: String = ""
        var token: String? = null
        var uri: String = ""
    }

    private class FakeClient(private val capture: Capture, private val status: Int = 200) : HttpClient() {
        override fun <T> send(request: HttpRequest, handler: HttpResponse.BodyHandler<T>): HttpResponse<T> {
            capture.uri = request.uri().toString()
            capture.token = request.headers().firstValue("X-Silo-Token").orElse(null)
            capture.body = String(collect(request), Charsets.UTF_8)
            @Suppress("UNCHECKED_CAST")
            return FakeResponse(status, request) as HttpResponse<T>
        }

        override fun <T> sendAsync(
            request: HttpRequest,
            handler: HttpResponse.BodyHandler<T>,
        ): CompletableFuture<HttpResponse<T>> = CompletableFuture.failedFuture(UnsupportedOperationException())

        override fun <T> sendAsync(
            request: HttpRequest,
            handler: HttpResponse.BodyHandler<T>,
            pushPromiseHandler: HttpResponse.PushPromiseHandler<T>?,
        ): CompletableFuture<HttpResponse<T>> = CompletableFuture.failedFuture(UnsupportedOperationException())

        override fun cookieHandler(): java.util.Optional<java.net.CookieHandler> = java.util.Optional.empty()
        override fun executor(): java.util.Optional<java.util.concurrent.Executor> = java.util.Optional.empty()

        override fun connectTimeout(): java.util.Optional<java.time.Duration> = java.util.Optional.empty()
        override fun followRedirects(): Redirect = Redirect.NEVER
        override fun proxy(): java.util.Optional<java.net.ProxySelector> = java.util.Optional.empty()
        override fun sslContext(): javax.net.ssl.SSLContext = javax.net.ssl.SSLContext.getDefault()
        override fun sslParameters(): javax.net.ssl.SSLParameters = javax.net.ssl.SSLParameters()
        override fun authenticator(): java.util.Optional<java.net.Authenticator> = java.util.Optional.empty()
        override fun version(): Version = Version.HTTP_1_1

        private fun collect(request: HttpRequest): ByteArray {
            val publisher = request.bodyPublisher().orElseGet { HttpRequest.BodyPublishers.noBody() }
            val collector = Collector()
            publisher.subscribe(collector)
            collector.latch.await()
            return collector.chunks.fold(ByteArray(0)) { acc, chunk -> acc + chunk }
        }

        private class Collector : java.util.concurrent.Flow.Subscriber<java.nio.ByteBuffer> {
            val latch = CountDownLatch(1)
            val chunks = CopyOnWriteArrayList<ByteArray>()

            override fun onSubscribe(subscription: java.util.concurrent.Flow.Subscription) {
                subscription.request(Long.MAX_VALUE)
            }

            override fun onNext(item: java.nio.ByteBuffer) {
                val copy = ByteArray(item.remaining())
                item.get(copy)
                chunks.add(copy)
            }

            override fun onError(throwable: Throwable?) {
                latch.countDown()
            }

            override fun onComplete() {
                latch.countDown()
            }
        }
    }

    private class FakeResponse(private val code: Int, private val req: HttpRequest) : HttpResponse<Void> {
        override fun statusCode(): Int = code
        override fun body(): Void? = null
        override fun headers(): java.net.http.HttpHeaders = java.net.http.HttpHeaders.of(emptyMap()) { _, _ -> true }
        override fun version(): HttpClient.Version = HttpClient.Version.HTTP_1_1
        override fun request(): HttpRequest = req
        override fun uri(): java.net.URI = req.uri()
        override fun previousResponse(): java.util.Optional<HttpResponse<Void>> = java.util.Optional.empty()
        override fun sslSession(): java.util.Optional<javax.net.ssl.SSLSession> = java.util.Optional.empty()
    }

    private val feedId: UUID = UUID.randomUUID()

    private fun feed() = FeedEntity(id = feedId, xmlUrl = "https://example.com/rss", title = "Ex", sourceKind = "rss")

    private fun article() = ArticleEntity(
        id = "a1",
        feedId = feedId,
        guid = "g1",
        title = "Title",
        link = "https://example.com/1",
        summary = "secret summary",
        excerpt = "secret excerpt",
        sourceKind = "rss",
        publishedAt = Instant.parse("2026-12-01T10:00:00Z"),
        fetchedAt = Instant.parse("2026-12-01T11:00:00Z"),
    )

    @Test
    fun postsSlimMetadataWithToken() {
        val capture = Capture()
        val mirror = HttpSiloMirror("http://silo:3000/", "tok123", FakeClient(capture))
        mirror.mirror(feed(), listOf(article()))
        assertEquals("http://silo:3000/internal/import", capture.uri)
        assertEquals("tok123", capture.token)
        assertTrue(capture.body.contains("xmlUrl"))
        assertTrue(capture.body.contains("https://example.com/rss"))
        assertTrue(capture.body.contains("Title"))
        assertFalse(capture.body.contains("secret summary"))
        assertFalse(capture.body.contains("secret excerpt"))
        assertFalse(capture.body.contains("\"summary\""))
        assertFalse(capture.body.contains("\"excerpt\""))
        assertFalse(capture.body.contains("\"image\""))
    }

    @Test
    fun skipsWhenUnconfiguredOrNothingToMirror() {
        val capture = Capture()
        val client = FakeClient(capture)
        HttpSiloMirror(null, "tok", client).mirror(feed(), listOf(article()))
        HttpSiloMirror(" ", "tok", client).mirror(feed(), listOf(article()))
        HttpSiloMirror("http://silo:3000", "tok", client).mirror(feed(), emptyList())
        HttpSiloMirror("http://silo:3000", "tok", client).mirror(FeedEntity(xmlUrl = "https://x"), listOf(article()))
        assertEquals("", capture.body)
    }

    @Test
    fun nonSuccessStatusThrows() {
        val mirror = HttpSiloMirror("http://silo:3000", null, FakeClient(Capture(), status = 503))
        val err = assertFailsWith<IllegalStateException> { mirror.mirror(feed(), listOf(article())) }
        assertTrue(err.message!!.contains("503"))
    }

    @Test
    fun tokenAbsentOmitsHeader() {
        val capture = Capture()
        val mirror = HttpSiloMirror("http://silo:3000", null, FakeClient(capture))
        mirror.mirror(feed(), listOf(article()))
        assertEquals(null, capture.token)
        assertTrue(capture.body.contains("example.com/rss"))
    }

    @Test
    fun payloadWithNullFeedIdSerializesNull() {
        val noId = FeedEntity(xmlUrl = "https://example.com/rss", title = "Ex")
        val payload = mirrorPayload(noId, listOf(article()))
        val feeds = payload["feeds"] as List<*>
        val first = feeds.first() as Map<*, *>
        assertEquals(null, first["id"])
    }

    @Test
    fun quietlySkipsEmptyArticleList() {
        val mirror: SiloMirror = mock()
        mirrorQuietly(mirror, feed(), emptyList())
        org.mockito.kotlin.verify(mirror, org.mockito.kotlin.never()).mirror(any(), any())
    }

    @Test
    fun quietlySwallowsMessagelessFailures() {
        val mirror: SiloMirror = mock()
        org.mockito.kotlin.whenever(mirror.mirror(any(), any())).thenThrow(RuntimeException())
        mirrorQuietly(mirror, feed(), listOf(article()))
    }

    @Test
    fun payloadSendsOnlySlimArticleFields() {
        val payload = mirrorPayload(feed(), listOf(article()))
        val articles = payload["articles"] as List<*>
        val first = articles.first() as Map<*, *>
        assertEquals(
            setOf("id", "feedId", "title", "link", "domain", "publishedAt"),
            first.keys,
        )
        assertEquals("2026-12-01T10:00:00Z", first["publishedAt"])
        assertFalse(first.containsKey("summary"))
        assertFalse(first.containsKey("excerpt"))
        assertFalse(first.containsKey("image"))
    }
}
