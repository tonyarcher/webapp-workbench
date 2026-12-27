package eightballapi.wire

import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class SiloSignalServiceTest {
    @Test
    fun disabledServiceDoesNotCallTransport() {
        val transport = mock<SiloTransport>()
        val service = SiloSignalService(transport, "", "")
        service.send(UUID.randomUUID(), listOf(WireSignal("hashtag", "food", "more")))
    }

    @Test
    fun forwardsTokenAndBodyForEachSignal() {
        val seen = mutableListOf<Triple<String, String, String>>()
        val transport = SiloTransport { url, token, body ->
            seen.add(Triple(url, token, body))
            "{}"
        }
        val id = UUID.randomUUID()
        val service = SiloSignalService(transport, "http://silo-api:3000/", "secret-token")
        service.send(id, listOf(WireSignal("hashtag", "food", "more"), WireSignal("domain", "example.com", "open")))
        assertEquals(2, seen.size)
        assertEquals("http://silo-api:3000/internal/users/$id/interest-feedback", seen[0].first)
        assertEquals("secret-token", seen[0].second)
        assertEquals("""{"kind":"hashtag","key":"food","action":"more"}""", seen[0].third)
        assertEquals("""{"kind":"domain","key":"example.com","action":"open"}""", seen[1].third)
    }

    @Test
    fun transportFailurePropagates() {
        val transport = SiloTransport { _, _, _ -> throw IllegalStateException("Silo answered 500") }
        val service = SiloSignalService(transport, "http://silo-api:3000", "tok")
        assertFailsWith<IllegalStateException> {
            service.send(UUID.randomUUID(), listOf(WireSignal("hashtag", "food", "more")))
        }
    }
}
