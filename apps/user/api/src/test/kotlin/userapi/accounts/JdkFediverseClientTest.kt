package userapi.accounts

import com.fasterxml.jackson.databind.ObjectMapper
import java.io.InputStream
import java.net.InetAddress
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpHeaders
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.util.Optional
import javax.net.ssl.SSLSession
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class JdkFediverseClientTest {
    private val publicAddr = InetAddress.getByName("93.184.216.34")
    private val appBody = """{"client_id":"cid","client_secret":"sec"}"""
    private val verifyBody = """{"id":"1","username":"alice","acct":"alice@mastodon.social"}"""
    private val tokenBody = """{"access_token":"tok"}"""

    private class Stub(status: Int, stream: InputStream) : HttpResponse<InputStream> {
        constructor(status: Int, bodyText: String) : this(status, bodyText.toByteArray(Charsets.UTF_8).inputStream())
        private val code: Int = status
        private val stream: InputStream = stream
        override fun statusCode(): Int = code
        override fun request(): HttpRequest = error("unused")
        override fun previousResponse(): Optional<HttpResponse<InputStream>> = Optional.empty()
        override fun headers(): HttpHeaders = HttpHeaders.of(mapOf()) { _, _ -> true }
        override fun body(): InputStream = stream
        override fun sslSession(): Optional<SSLSession> = Optional.empty()
        override fun uri(): URI = URI.create("https://stub.invalid")
        override fun version(): HttpClient.Version = HttpClient.Version.HTTP_1_1
    }

    private fun client(
        body: String = appBody,
        status: Int = 200,
        addresses: Array<InetAddress> = arrayOf(publicAddr),
        capture: (HttpRequest) -> Unit = {},
    ): JdkFediverseClient = JdkFediverseClient(
        mapper = ObjectMapper(),
        readTimeout = Duration.ofSeconds(10),
        resolveAddresses = { addresses },
        fetch = { req ->
            capture(req)
            Stub(status, body)
        },
    )

    @Test
    fun registerAppParsesAndShapesForm() {
        var sent: HttpRequest? = null
        val app = client(body = appBody) { req ->
            sent = req
        }.registerApp("mastodon.social", "https://x/cb", "workbench", "https://x")
        assertEquals(FediverseApp("cid", "sec"), app)
        val req = sent!!
        assertEquals("https://mastodon.social/api/v1/apps", req.uri().toString())
        assertEquals("POST", req.method())
        assertEquals("application/x-www-form-urlencoded", req.headers().firstValue("Content-Type").get())
    }

    @Test
    fun exchangeCodeReturnsToken() {
        val token = client(
            body = tokenBody,
        ).exchangeCode("mastodon.social", FediverseApp("cid", "sec"), "https://x/cb", "code")
        assertEquals("tok", token)
    }

    @Test
    fun verifyCredentialsParsesAccount() {
        val account = client(body = verifyBody).verifyCredentials("mastodon.social", "tok")
        assertEquals(FediverseAccount(id = "1", username = "alice", acct = "alice@mastodon.social"), account)
    }

    @Test
    fun acctFallsBackToUsername() {
        val account = client(body = """{"id":"1","username":"alice"}""").verifyCredentials("mastodon.social", "t")
        assertEquals("alice", account.acct)
    }

    @Test
    fun non2xxFails() {
        assertFailsWith<FediverseException> {
            client(status = 500).registerApp("mastodon.social", "https://x/cb", "app", null)
        }
        assertFailsWith<FediverseException> {
            client(status = 302).registerApp("mastodon.social", "https://x/cb", "app", null)
        }
        // Upper edge of the accepted range still succeeds.
        val app = client(status = 299).registerApp("mastodon.social", "https://x/cb", "app", null)
        assertEquals(FediverseApp("cid", "sec"), app)
    }

    @Test
    fun missingAppFieldsFail() {
        assertFailsWith<FediverseException> {
            client(body = "{}").registerApp("mastodon.social", "https://x/cb", "app", null)
        }
        assertFailsWith<FediverseException> {
            client(body = """{"client_id":"only-id"}""").registerApp("mastodon.social", "https://x/cb", "app", null)
        }
        assertFailsWith<FediverseException> {
            client(
                body = """{"client_secret":"only-secret"}""",
            ).registerApp("mastodon.social", "https://x/cb", "app", null)
        }
        assertFailsWith<FediverseException> {
            client(
                body = """{"client_id":123,"client_secret":"sec"}""",
            ).registerApp("mastodon.social", "https://x/cb", "app", null)
        }
    }

    @Test
    fun missingAccountOrTokenFieldsFail() {
        assertFailsWith<FediverseException> {
            client(body = """{"id":"1"}""").verifyCredentials("mastodon.social", "t")
        }
        assertFailsWith<FediverseException> {
            client(body = """{"username":"alice"}""").verifyCredentials("mastodon.social", "t")
        }
        assertFailsWith<FediverseException> {
            client(body = """{"access_token":""}""").exchangeCode("mastodon.social", FediverseApp("a", "b"), "u", "c")
        }
    }

    @Test
    fun badJsonFails() {
        assertFailsWith<FediverseException> {
            client(body = "not json").registerApp("mastodon.social", "https://x/cb", "app", null)
        }
    }

    @Test
    fun oversizedBodyFails() {
        val huge = "x".repeat(70 * 1024)
        assertFailsWith<FediverseException> {
            client(body = huge).registerApp("mastodon.social", "https://x/cb", "app", null)
        }
    }

    @Test
    fun exactCapBodySucceeds() {
        // A body of exactly MAX_BODY_BYTES passes the cap; padding stays inside the secret value.
        val prefix = """{"client_id":"cid","client_secret":"sec"""
        val pad = "p".repeat(64 * 1024 - prefix.length - 2)
        val body = prefix + pad + "\"}"
        assertEquals(64 * 1024, body.length)
        val app = client(body = body).registerApp("mastodon.social", "https://x/cb", "app", null)
        assertEquals("cid", app.clientId)
        assertTrue(app.clientSecret.startsWith("sec"))
    }

    @Test
    fun unreadableBodyFails() {
        val broken = object : InputStream() {
            override fun read(): Int = throw java.io.IOException("nope")
        }
        val c = JdkFediverseClient(
            mapper = ObjectMapper(),
            readTimeout = Duration.ofSeconds(10),
            resolveAddresses = { arrayOf(publicAddr) },
            fetch = { Stub(200, broken) },
        )
        assertFailsWith<FediverseException> { c.registerApp("mastodon.social", "https://x/cb", "app", null) }
    }

    @Test
    fun privateAddressesAreRejected() {
        for (addr in listOf("127.0.0.1", "10.0.0.1", "192.168.1.1", "169.254.169.254", "::1", "0.0.0.0", "224.0.0.1")) {
            val c = JdkFediverseClient(
                mapper = ObjectMapper(),
                readTimeout = Duration.ofSeconds(10),
                resolveAddresses = { arrayOf(InetAddress.getByName(addr)) },
                fetch = { Stub(200, appBody) },
            )
            assertFailsWith<FediverseException>("addr $addr") {
                c.registerApp("mastodon.social", "https://x/cb", "app", null)
            }
        }
    }

    @Test
    fun unresolvableHostIsRejected() {
        val c = JdkFediverseClient(
            mapper = ObjectMapper(),
            readTimeout = Duration.ofSeconds(10),
            resolveAddresses = { throw java.net.UnknownHostException() },
            fetch = { Stub(200, appBody) },
        )
        assertFailsWith<FediverseException> { c.registerApp("nope.invalid", "https://x/cb", "app", null) }
    }

    @Test
    fun emptyResolutionIsRejected() {
        val c = JdkFediverseClient(
            mapper = ObjectMapper(),
            readTimeout = Duration.ofSeconds(10),
            resolveAddresses = { arrayOf() },
            fetch = { Stub(200, appBody) },
        )
        assertFailsWith<FediverseException> { c.registerApp("mastodon.social", "https://x/cb", "app", null) }
    }

    @Test
    fun fetchFailureFails() {
        val c = JdkFediverseClient(
            mapper = ObjectMapper(),
            readTimeout = Duration.ofSeconds(10),
            resolveAddresses = { arrayOf(publicAddr) },
            fetch = { throw java.io.IOException() },
        )
        assertFailsWith<FediverseException> { c.registerApp("mastodon.social", "https://x/cb", "app", null) }
    }

    @Test
    fun bearerTokenHeaderSet() {
        var sent: HttpRequest? = null
        client(body = verifyBody) { req -> sent = req }.verifyCredentials("mastodon.social", "secret-token")
        assertEquals("Bearer secret-token", sent!!.headers().firstValue("Authorization").get())
    }

    @Test
    fun noRedirectsFollowedConstant() {
        // followRedirects(NEVER); a 3xx is a non-2xx failure, asserted above. Sanity-check scheme.
        var sent: HttpRequest? = null
        client(body = appBody) { req -> sent = req }.registerApp("mastodon.social", "https://x/cb", "app", null)
        assertTrue(sent!!.uri().toString().startsWith("https://"))
    }
}
