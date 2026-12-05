package timesupapi.push

import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.Test
import java.math.BigInteger
import java.net.InetSocketAddress
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.interfaces.ECPrivateKey
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.util.Base64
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
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/push") { exchange ->
            capture.authHeader = exchange.requestHeaders.getFirst("Authorization")
            capture.encoding = exchange.requestHeaders.getFirst("Content-Encoding")
            capture.urgency = exchange.requestHeaders.getFirst("Urgency")
            capture.bodyBytes = exchange.requestBody.readBytes()
            capture.bodySize = capture.bodyBytes.size
            exchange.sendResponseHeaders(capture.status, -1)
            exchange.close()
        }
        server.start()
        return try {
            val endpoint = "http://127.0.0.1:" + server.address.port + "/push"
            block(HttpWebPushSender(vapid()), endpoint)
        } finally {
            server.stop(0)
        }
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
        val sender = HttpWebPushSender(vapid())
        val refused = subscription("http://127.0.0.1:1/push")
        assertEquals(PushSendResult.FAILED, sender.send(refused, "{}"))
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
