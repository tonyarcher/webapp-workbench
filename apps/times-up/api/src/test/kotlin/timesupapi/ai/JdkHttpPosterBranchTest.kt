package timesupapi.ai

import java.net.Authenticator
import java.net.CookieHandler
import java.net.ProxySelector
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpHeaders
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.util.Optional
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLParameters
import javax.net.ssl.SSLSession
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

/** Records requests and answers a canned body; no sockets. */
private class FakeHttpClient(private val status: Int = 200, private val body: String = "hello") : HttpClient() {
    val methods = mutableListOf<String>()

    @Suppress("UNCHECKED_CAST")
    override fun <T> send(request: HttpRequest, handler: HttpResponse.BodyHandler<T>): HttpResponse<T> {
        methods.add(request.method())
        return FakeResponse(
            status,
            request.method() != "DELETE",
            body,
            request,
        ) as HttpResponse<T>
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

    override fun cookieHandler(): Optional<CookieHandler> = Optional.empty()
    override fun connectTimeout(): Optional<Duration> = Optional.empty()
    override fun followRedirects(): Redirect = Redirect.NORMAL
    override fun proxy(): Optional<ProxySelector> = Optional.empty()
    override fun authenticator(): Optional<Authenticator> = Optional.empty()
    override fun sslContext(): SSLContext = SSLContext.getDefault()
    override fun sslParameters(): SSLParameters = SSLParameters()
    override fun version(): HttpClient.Version = HttpClient.Version.HTTP_2
    override fun executor(): Optional<Executor> = Optional.of(Executors.newVirtualThreadPerTaskExecutor())
}

private class FakeResponse(
    private val status: Int,
    private val hasBody: Boolean,
    private val bodyText: String,
    private val request: HttpRequest,
) : HttpResponse<String> {
    override fun statusCode(): Int = status
    override fun body(): String? = if (hasBody) bodyText else null
    override fun headers(): HttpHeaders = HttpHeaders.of(emptyMap()) { _, _ -> true }
    override fun request(): HttpRequest = request
    override fun version(): HttpClient.Version = HttpClient.Version.HTTP_2
    override fun uri(): URI = request.uri()
    override fun sslSession(): Optional<SSLSession> = Optional.empty()
    override fun previousResponse(): Optional<HttpResponse<String>> = Optional.empty()
}

class JdkHttpPosterBranchTest {
    @Test
    fun getPostDelete() {
        val client = FakeHttpClient()
        val poster = JdkHttpPoster(client)
        assertEquals("hello", poster.get("https://example.com/x", emptyMap(), 5_000L).body)
        assertEquals("hello", poster.post("https://example.com/x", emptyMap(), "{}", 5_000L).body)
        assertEquals(200, poster.delete("https://example.com/x", emptyMap(), 5_000L).status)
        assertEquals(listOf("GET", "POST", "DELETE"), client.methods)
    }

    @Test
    fun badUrlThrows() {
        assertFailsWith<AiException> {
            JdkHttpPoster().get("ht!tp:// bad", emptyMap(), 5_000L)
        }
    }

    @Test
    fun helpers() {
        assertEquals(emptyMap(), basicAuth("", "x"))
        assertTrue(basicAuth("u", "p")["Authorization"]?.startsWith("Basic ") == true)
        assertEquals("ok", requireOk(HttpResult(200, "ok"), "x"))
        assertFailsWith<AiException> { requireOk(HttpResult(500, "e"), "svc") }
        assertFailsWith<AiException> { parseBody("not json", "svc") }
    }
}
