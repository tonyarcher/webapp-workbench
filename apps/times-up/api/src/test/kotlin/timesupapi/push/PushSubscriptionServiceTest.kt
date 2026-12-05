package timesupapi.push

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class PushSubscriptionServiceTest {
    private val subscriptions: PushSubscriptionRepo = mock()
    private val dispatcher: PushDispatcher = mock()
    private val service = PushSubscriptionService(subscriptions, dispatcher)
    private val userId = UUID.randomUUID()
    private val endpointUrl = "https://push.example.com/sub/1"
    private val body = PushSubscriptionBody(
        endpoint = endpointUrl,
        p256dh = "p256dh-key",
        auth = "auth-secret",
    )

    @Test
    fun firstSubscriptionSeedsBaselines() {
        whenever(subscriptions.findByUserId(userId)).thenReturn(emptyList())
        whenever(subscriptions.findByUserIdAndEndpoint(userId, endpointUrl)).thenReturn(null)
        whenever(subscriptions.save(any<PushSubscriptionEntity>())).thenAnswer { it.arguments[0] }

        service.register(userId, body)

        val order = org.mockito.kotlin.inOrder(dispatcher, subscriptions)
        order.verify(dispatcher).seedBaselines(userId)
        order.verify(subscriptions).save(any<PushSubscriptionEntity>())
    }

    @Test
    fun concurrentInsertRaceRotatesKeysOnExistingRow() {
        val raced = PushSubscriptionEntity(userId = userId, endpoint = endpointUrl)
        whenever(subscriptions.findByUserId(userId)).thenReturn(emptyList())
        whenever(subscriptions.findByUserIdAndEndpoint(userId, endpointUrl)).thenReturn(null, raced)
        whenever(subscriptions.save(any<PushSubscriptionEntity>())).thenThrow(
            org.springframework.dao.DataIntegrityViolationException("dup"),
        ).thenAnswer { it.arguments[0] }

        service.register(userId, body)

        assertEquals("p256dh-key", raced.p256dh)
        assertEquals("auth-secret", raced.auth)
    }

    @Test
    fun secondSubscriptionDoesNotReseed() {
        val existing = PushSubscriptionEntity(userId = userId, endpoint = "https://push.example.com/sub/0")
        whenever(subscriptions.findByUserId(userId)).thenReturn(listOf(existing))
        whenever(subscriptions.findByUserIdAndEndpoint(userId, endpointUrl)).thenReturn(null)
        whenever(subscriptions.save(any<PushSubscriptionEntity>())).thenAnswer { it.arguments[0] }

        service.register(userId, body)

        verify(dispatcher, never()).seedBaselines(any())
    }

    @Test
    fun blankFieldsAreRejected() {
        val err = assertFailsWith<ApiException> {
            service.register(userId, PushSubscriptionBody(endpoint = "", p256dh = "k", auth = "a"))
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    @Test
    fun nonPublicEndpointsAreRejected() {
        for (endpoint in listOf("http://push.example.com/s", "https://localhost/s", "https://10.0.0.1/s")) {
            assertFailsWith<ApiException> {
                service.register(userId, body.copy(endpoint = endpoint))
            }
        }
        verify(subscriptions, never()).save(any())
    }

    @Test
    fun morePrivateEndpointsAreRejected() {
        for (endpoint in listOf(
            "https://127.0.0.1/s",
            "https://192.168.1.5/s",
            "https://172.20.0.1/s",
            "https://[::1]/s",
            "not a url",
        )) {
            assertFailsWith<ApiException> {
                service.register(userId, body.copy(endpoint = endpoint))
            }
        }
    }

    @Test
    fun existingSubscriptionKeysRotateWithoutReseeding() {
        val row = PushSubscriptionEntity(userId = userId, endpoint = endpointUrl)
        whenever(subscriptions.findByUserId(userId)).thenReturn(listOf(row))
        whenever(subscriptions.findByUserIdAndEndpoint(userId, endpointUrl)).thenReturn(row)
        whenever(subscriptions.save(any<PushSubscriptionEntity>())).thenAnswer { it.arguments[0] }

        service.register(userId, body.copy(p256dh = "rotated"))

        assertEquals("rotated", row.p256dh)
        verify(dispatcher, never()).seedBaselines(any())
    }

    @Test
    fun nullFieldsAreRejected() {
        assertFailsWith<ApiException> { service.register(userId, PushSubscriptionBody()) }
        assertFailsWith<ApiException> { service.register(userId, body.copy(p256dh = null)) }
        assertFailsWith<ApiException> { service.register(userId, body.copy(auth = null)) }
    }

    @Test
    fun remainingPrivateRangesAreRejected() {
        val hosts =
            listOf("169.254.1.1", "172.16.0.1", "172.17.0.1", "172.18.0.1", "172.19.0.1", "172.30.0.1", "172.31.0.1")
        for (host in hosts) {
            assertFailsWith<ApiException> {
                service.register(userId, body.copy(endpoint = "https://" + host + "/s"))
            }
        }
    }

    @Test
    fun removeDeletesOnlyTheNamedEndpoint() {
        val row = PushSubscriptionEntity(userId = userId, endpoint = endpointUrl)
        whenever(subscriptions.findByUserIdAndEndpoint(userId, endpointUrl)).thenReturn(row)

        service.remove(userId, body)

        verify(subscriptions).delete(row)
    }
}
