package timesupapi.push

import org.junit.jupiter.api.Test
import java.math.BigInteger
import java.net.Authenticator
import java.net.ProxySelector
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpHeaders
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.interfaces.ECPrivateKey
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.time.Duration
import java.util.Base64
import java.util.Optional
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLParameters
import javax.net.ssl.SSLSession
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class PushSenderTest {
    private fun keyPair(): KeyPair =
        KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()

    private fun padded(value: BigInteger): ByteArray {
        val bytes = value.toByteArray()
        val out = ByteArray(32)
        val copyLength = minOf(32, bytes.size)
        bytes.copyInto(out, 32 - copyLength, bytes.size - copyLength, bytes.size)
        return out
    }

    private fun publicBytes(pair: KeyPair): ByteArray {
        val pub = pair.public as ECPublicKey
        return byteArrayOf(4) + padded(pub.w.affineX) + padded(pub.w.affineY)
    }

    private fun b64(bytes: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)

    private fun vapid(): VapidSettings {
        val pair = keyPair()
        val priv = pair.private as ECPrivateKey
        return VapidSettings(b64(publicBytes(pair)), b64(padded(priv.s)), "mailto:test@example.com")
    }

    private fun subscription(endpoint: String): PushSubscriptionEntity {
        val client = keyPair()
        lastClientPair = client
        return PushSubscriptionEntity(
            endpoint = endpoint,
            p256dh = b64(publicBytes(client)),
            auth = b64(ByteArray(16) { 7 }),
        )
    }

    private var lastClientPair: KeyPair? = null
    private var lastAuthSecret: ByteArray = ByteArray(16) { 7 }

    private class Capture {
        var status = 201
        var authHeader: String? = null
        var encoding: String? = null
        var urgency: String? = null
        var bodySize = 0
        var bodyBytes: ByteArray = ByteArray(0)
    }

    private fun serve(capture: Capture, block: (PushSender, String) -> PushSendResult): PushSendResult {
        val client = FakeHttpClient(capture)
        return block(HttpWebPushSender(vapid(), client), "https://push.example.com/push")
    }

    /** Records the request and answers a canned status; no sockets. */
    private class FakeHttpClient(private val capture: Capture, private val failWith: Throwable? = null) :
        HttpClient() {
        private fun publisherBytes(request: HttpRequest): ByteArray {
            val publisher = request.bodyPublisher().orElseGet { HttpRequest.BodyPublishers.noBody() }
            val collector = CollectingSubscriber()
            publisher.subscribe(collector)
            collector.awaitDone()
            return collector.bytes()
        }

        /** Collects a request body publisher's buffers; in-memory only. */
        private class CollectingSubscriber : java.util.concurrent.Flow.Subscriber<java.nio.ByteBuffer> {
            private val latch = java.util.concurrent.CountDownLatch(1)
            private val chunks = java.util.concurrent.CopyOnWriteArrayList<ByteArray>()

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

            fun awaitDone() {
                latch.await()
            }

            fun bytes(): ByteArray = chunks.fold(ByteArray(0)) { acc, chunk -> acc + chunk }
        }

        @Suppress("UNCHECKED_CAST")
        override fun <T> send(request: HttpRequest, handler: HttpResponse.BodyHandler<T>): HttpResponse<T> {
            failWith?.let { throw it }
            capture.authHeader = request.headers().firstValue("Authorization").orElse(null)
            capture.encoding = request.headers().firstValue("Content-Encoding").orElse(null)
            capture.urgency = request.headers().firstValue("Urgency").orElse(null)
            capture.bodyBytes = publisherBytes(request)
            capture.bodySize = capture.bodyBytes.size
            return FakeResponse(capture.status, request) as HttpResponse<T>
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

        override fun cookieHandler(): Optional<java.net.CookieHandler> = Optional.empty()
        override fun connectTimeout(): Optional<Duration> = Optional.empty()
        override fun followRedirects(): Redirect = Redirect.NORMAL
        override fun proxy(): Optional<ProxySelector> = Optional.empty()
        override fun authenticator(): Optional<Authenticator> = Optional.empty()
        override fun sslContext(): SSLContext = SSLContext.getDefault()
        override fun sslParameters(): SSLParameters = SSLParameters()
        override fun version(): HttpClient.Version = HttpClient.Version.HTTP_2
        override fun executor(): Optional<Executor> = Optional.of(Executors.newVirtualThreadPerTaskExecutor())
    }

    private class FakeResponse(private val status: Int, private val request: HttpRequest) : HttpResponse<Void> {
        override fun statusCode(): Int = status
        override fun body(): Void? = null
        override fun headers(): HttpHeaders = HttpHeaders.of(emptyMap()) { _, _ -> true }
        override fun request(): HttpRequest = request
        override fun version(): HttpClient.Version = HttpClient.Version.HTTP_2
        override fun uri(): URI = request.uri()
        override fun sslSession(): Optional<SSLSession> = Optional.empty()
        override fun previousResponse(): Optional<HttpResponse<Void>> = Optional.empty()
    }

    @Test
    fun sendsEncryptedPayloadWithVapidAuth() {
        val capture = Capture()
        val result = serve(capture) { sender, endpoint ->
            sender.send(subscription(endpoint), """{"title":"Times Up"}""")
        }
        assertEquals(PushSendResult.SENT, result)
        assertTrue(
            capture.authHeader?.startsWith("WebPush ") == true || capture.authHeader?.startsWith("vapid t=") == true,
            capture.authHeader,
        )
        assertEquals("aes128gcm", capture.encoding)
        assertEquals("high", capture.urgency)
        assertTrue(capture.bodySize > 0, "encrypted body present")
    }

    @Test
    fun payloadDecryptsForSubscriptionKeys() {
        val capture = Capture()
        val payload = """{"title":"Times Up","body":"hello"}"""
        val result = serve(capture) { sender, endpoint ->
            sender.send(subscription(endpoint), payload)
        }
        assertEquals(PushSendResult.SENT, result)
        val client = lastClientPair!!
        assertTrue(capture.bodyBytes[20] == 65.toByte(), "idlen byte must be the keyid length")
        val decrypted = decryptAes128gcm(capture.bodyBytes, client)
        assertEquals(payload, decrypted)
    }

    private fun decryptAes128gcm(body: ByteArray, client: KeyPair): String {
        val salt = body.copyOfRange(0, 16)
        val serverPubBytes = body.copyOfRange(21, 86)
        val ciphertext = body.copyOfRange(86, body.size)
        val shared = sharedSecret(client, serverPubBytes)
        val info = "WebPush: info".toByteArray() + byteArrayOf(0) + publicBytes(client) + serverPubBytes
        val ikm = hkdf(lastAuthSecret, shared, info, 32)
        val cek = hkdf(salt, ikm, "Content-Encoding: aes128gcm".toByteArray() + byteArrayOf(0), 16)
        val nonce = hkdf(salt, ikm, "Content-Encoding: nonce".toByteArray() + byteArrayOf(0), 12)
        val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(
            javax.crypto.Cipher.DECRYPT_MODE,
            javax.crypto.spec.SecretKeySpec(cek, "AES"),
            javax.crypto.spec.GCMParameterSpec(128, nonce),
        )
        val plain = cipher.doFinal(ciphertext)
        return plain.copyOfRange(0, plain.size - 1).toString(Charsets.UTF_8)
    }

    private fun sharedSecret(client: KeyPair, serverPubBytes: ByteArray): ByteArray {
        val params = java.security.AlgorithmParameters.getInstance("EC").apply {
            init(java.security.spec.ECGenParameterSpec("secp256r1"))
        }
        val ecParams = params.getParameterSpec(java.security.spec.ECParameterSpec::class.java)
        val point = java.security.spec.ECPoint(
            java.math.BigInteger(1, serverPubBytes.copyOfRange(1, 33)),
            java.math.BigInteger(1, serverPubBytes.copyOfRange(33, 65)),
        )
        val serverPub = java.security.KeyFactory.getInstance("EC")
            .generatePublic(java.security.spec.ECPublicKeySpec(point, ecParams))
        val agreement = javax.crypto.KeyAgreement.getInstance("ECDH")
        agreement.init(client.private)
        agreement.doPhase(serverPub, true)
        return agreement.generateSecret()
    }

    private fun hkdf(salt: ByteArray, ikm: ByteArray, info: ByteArray, length: Int): ByteArray {
        fun hmac(key: ByteArray, data: ByteArray): ByteArray {
            val mac = javax.crypto.Mac.getInstance("HmacSHA256")
            mac.init(javax.crypto.spec.SecretKeySpec(if (key.isEmpty()) ByteArray(32) else key, "HmacSHA256"))
            return mac.doFinal(data)
        }
        val prk = hmac(salt, ikm)
        var out = ByteArray(0)
        var previous = ByteArray(0)
        var counter = 1
        while (out.size < length) {
            previous = hmac(prk, previous + info + counter.toByte())
            out += previous
            counter++
        }
        return out.copyOf(length)
    }

    @Test
    fun gonePushServiceAnswersGone() {
        val capture = Capture().apply { status = 410 }
        val result = serve(capture) { sender, endpoint -> sender.send(subscription(endpoint), "{}") }
        assertEquals(PushSendResult.GONE, result)
    }

    @Test
    fun missingPushServiceAnswersGone() {
        val capture = Capture().apply { status = 404 }
        val result = serve(capture) { sender, endpoint -> sender.send(subscription(endpoint), "{}") }
        assertEquals(PushSendResult.GONE, result)
    }

    @Test
    fun serverErrorAnswersFailed() {
        val capture = Capture().apply { status = 500 }
        val result = serve(capture) { sender, endpoint -> sender.send(subscription(endpoint), "{}") }
        assertEquals(PushSendResult.FAILED, result)
    }

    @Test
    fun malformedVapidKeysRefuseToSend() {
        val sender = HttpWebPushSender(VapidSettings("!!!not-base64!!!", "%%%", "mailto:test@example.com"))
        assertEquals(
            PushSendResult.FAILED,
            sender.send(subscription("https://push.example.com/s"), "{}"),
        )
    }

    @Test
    fun unreachablePushServiceAnswersFailed() {
        val client = FakeHttpClient(Capture(), failWith = java.net.ConnectException("refused"))
        val sender = HttpWebPushSender(vapid(), client)
        assertEquals(PushSendResult.FAILED, sender.send(subscription("https://push.example.com/push"), "{}"))
    }

    @Test
    fun disabledVapidRefusesToSend() {
        val sender = HttpWebPushSender(VapidSettings("", "", "mailto:test@example.com"))
        assertEquals(PushSendResult.FAILED, sender.send(subscription("https://push.example.com/s"), "{}"))
    }
}

class PushSchedulerTest {
    @Test
    fun tickDispatchesEverySubscribedUserAndSurvivesFailures() {
        val subscriptions: PushSubscriptionRepo = org.mockito.kotlin.mock()
        val dispatcher: PushDispatcher = org.mockito.kotlin.mock()
        val first = java.util.UUID.randomUUID()
        val second = java.util.UUID.randomUUID()
        org.mockito.kotlin.whenever(subscriptions.distinctUserIds()).thenReturn(listOf(first, second))
        org.mockito.kotlin.whenever(
            dispatcher.dispatch(org.mockito.kotlin.eq(first), org.mockito.kotlin.any()),
        ).thenThrow(
            org.springframework.dao.DataAccessResourceFailureException("down"),
        )
        org.mockito.kotlin.whenever(
            dispatcher.dispatch(org.mockito.kotlin.eq(second), org.mockito.kotlin.any()),
        ).thenReturn(
            PushDispatchSummary(1, 2, 0),
        )

        PushScheduler(subscriptions, dispatcher).tick(java.time.Instant.now())

        org.mockito.kotlin.verify(dispatcher).dispatch(org.mockito.kotlin.eq(first), org.mockito.kotlin.any())
        org.mockito.kotlin.verify(dispatcher).dispatch(org.mockito.kotlin.eq(second), org.mockito.kotlin.any())
    }

    @Test
    fun schedulerStopsMidLoopWhenStopped() {
        val subscriptions: PushSubscriptionRepo = org.mockito.kotlin.mock()
        val dispatcher: PushDispatcher = org.mockito.kotlin.mock()
        val first = java.util.UUID.randomUUID()
        val second = java.util.UUID.randomUUID()
        org.mockito.kotlin.whenever(subscriptions.distinctUserIds()).thenReturn(listOf(first, second))
        val scheduler = PushScheduler(subscriptions, dispatcher)
        org.mockito.kotlin.whenever(
            dispatcher.dispatch(org.mockito.kotlin.eq(first), org.mockito.kotlin.any()),
        ).thenAnswer {
            scheduler.stop()
            PushDispatchSummary(0, 0, 0)
        }

        scheduler.tick(java.time.Instant.now())

        org.mockito.kotlin.verify(dispatcher).dispatch(org.mockito.kotlin.eq(first), org.mockito.kotlin.any())
        org.mockito.kotlin.verify(dispatcher, org.mockito.kotlin.never()).dispatch(
            org.mockito.kotlin.eq(second),
            org.mockito.kotlin.any(),
        )
    }

    @Test
    fun stoppedSchedulerDoesNothing() {
        val subscriptions: PushSubscriptionRepo = org.mockito.kotlin.mock()
        val dispatcher: PushDispatcher = org.mockito.kotlin.mock()
        val scheduler = PushScheduler(subscriptions, dispatcher)
        scheduler.stop()

        scheduler.tick(java.time.Instant.now())

        org.mockito.kotlin.verify(dispatcher, org.mockito.kotlin.never()).dispatch(
            org.mockito.kotlin.any(),
            org.mockito.kotlin.any(),
        )
    }
}
