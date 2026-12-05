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
        return PushSubscriptionEntity(
            endpoint = endpoint,
            p256dh = b64(publicBytes(client)),
            auth = b64(ByteArray(16) { 7 }),
        )
    }

    private class Capture {
        var status = 201
        var authHeader: String? = null
        var encoding: String? = null
        var bodySize = 0
    }

    private fun serve(capture: Capture, block: (PushSender, String) -> PushSendResult): PushSendResult {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/push") { exchange ->
            capture.authHeader = exchange.requestHeaders.getFirst("Authorization")
            capture.encoding = exchange.requestHeaders.getFirst("Content-Encoding")
            capture.bodySize = exchange.requestBody.readBytes().size
            exchange.sendResponseHeaders(capture.status, -1)
            exchange.close()
        }
        server.start()
        return try {
            val endpoint = "http://127.0.0.1:" + server.address.port + "/push"
            block(LibraryPushSender(vapid()), endpoint)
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
        assertTrue(capture.bodySize > 0, "encrypted body present")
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
        val sender = LibraryPushSender(VapidSettings("!!!not-base64!!!", "%%%", "mailto:test@example.com"))
        assertEquals(
            PushSendResult.FAILED,
            sender.send(subscription("https://push.example.com/s"), "{}"),
        )
    }

    @Test
    fun disabledVapidRefusesToSend() {
        val sender = LibraryPushSender(VapidSettings("", "", "mailto:test@example.com"))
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
