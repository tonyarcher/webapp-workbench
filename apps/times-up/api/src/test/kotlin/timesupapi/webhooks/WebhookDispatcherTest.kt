package timesupapi.webhooks

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import java.time.Instant
import java.util.UUID
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

class WebhookDispatcherTest {
    private val sender: WebhookSender = mock()
    private val service = WebhookDispatcher(sender)

    private fun hook(url: String = "https://hooks.example.com/x", secret: String = "s3cret"): WebhookEntity =
        WebhookEntity(userId = UUID.randomUUID(), url = url, secret = secret, events = "board.entry_added")

    private fun hmacHex(secret: String, body: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(secret.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        return mac.doFinal(body.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }

    @Test
    fun deliversWithSignatureHeader() {
        whenever(sender.post(any(), any(), any(), any())).thenReturn(200)
        // The dispatcher signs with the hook secret; capture via answer inspection.
        var capturedBody = ""
        var capturedSig = ""
        whenever(sender.post(any(), any(), any(), any())).thenAnswer { invocation ->
            capturedBody = invocation.getArgument<String>(1)
            capturedSig = invocation.getArgument<String>(2)
            200
        }

        val result = service.dispatch(
            hook(),
            "board.entry_added",
            """{"boardId":"b1"}""",
            Instant.parse("2026-12-08T12:00:00Z"),
        )

        assertEquals(1, result.attempts)
        assertEquals(true, result.delivered)
        assertEquals(200, result.statusCode)
        assertTrue(capturedBody.contains(""""event":"board.entry_added""""), "body carries event: $capturedBody")
        assertEquals(hmacHex("s3cret", capturedBody), capturedSig, "signature is HMAC-SHA256 of the exact body")
    }

    @Test
    fun retriesWithBackoffThenSucceeds() {
        val times = mutableListOf<Instant>()
        whenever(sender.post(any(), any(), any(), any())).thenAnswer {
            times += Instant.now()
            if (times.size < 3) 500 else 200
        }

        val result = service.dispatch(hook(), "board.entry_added", "{}", Instant.parse("2026-12-08T12:00:00Z"))

        assertEquals(3, result.attempts)
        assertEquals(true, result.delivered)
    }

    @Test
    fun rejectsPrivateUrlBeforeSending() {
        val error = org.junit.jupiter.api.Assertions.assertThrows(timesupapi.platform.ApiException::class.java) {
            service.dispatch(
                hook(url = "http://127.0.0.1/hook"),
                "board.entry_added",
                "{}",
                Instant.parse("2026-12-08T12:00:00Z"),
            )
        }
        assertEquals(org.springframework.http.HttpStatus.BAD_REQUEST, error.status)
        org.mockito.kotlin.verify(sender, org.mockito.kotlin.never()).post(any(), any(), any(), any())
    }
}
