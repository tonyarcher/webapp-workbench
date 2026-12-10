package timesupapi.websub

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals

private const val BASE_URL = "https://app.example.com/"
private const val OK_STATUS = 202

class WebsubManagerTest {
    private val rows: WebsubRepo = mock()
    private val hubs: WebsubHubClient = mock()
    private val subs = WebsubService(rows)

    @Test
    fun skipsWithoutBaseUrl() {
        val manager = WebsubManager(rows, hubs, subs, "")
        manager.tick()
        verifyNoInteractions(hubs)
        verify(rows, never()).findAll()
    }

    @Test
    fun subscribeSetsPendingOnAccepted() {
        val row = row("discovered")
        whenever(rows.findAll()).thenReturn(listOf(row))
        whenever(hubs.subscribe(any(), any(), any(), any(), any())).thenReturn(OK_STATUS)
        whenever(rows.markPendingIfNotActive(any(), any())).thenReturn(1)
        WebsubManager(rows, hubs, subs, BASE_URL).tick()
        verify(rows).markPendingIfNotActive(org.mockito.kotlin.eq(row.feedId), any())
    }

    @Test
    fun verifiedDuringSubscribeStaysActive() {
        val row = row("discovered")
        whenever(rows.findAll()).thenReturn(listOf(row))
        whenever(hubs.subscribe(any(), any(), any(), any(), any())).thenAnswer {
            row.status = "active"
            OK_STATUS
        }
        whenever(rows.markPendingIfNotActive(any(), any())).thenReturn(0)
        WebsubManager(rows, hubs, subs, BASE_URL).tick()
        verify(rows).markPendingIfNotActive(org.mockito.kotlin.eq(row.feedId), any())
        verify(rows, never()).save(any<WebsubEntity>())
        assertEquals("active", row.status)
    }

    @Test
    fun failureLeavesRowForNextTick() {
        whenever(rows.findAll()).thenReturn(listOf(row("discovered")))
        whenever(hubs.subscribe(any(), any(), any(), any(), any()))
            .thenThrow(IllegalArgumentException("hub unreachable"))
        val manager = WebsubManager(rows, hubs, subs, BASE_URL)
        manager.tick()
        verify(rows, never()).save(any<WebsubEntity>())
    }

    @Test
    fun rejectedHubLeavesRow() {
        whenever(rows.findAll()).thenReturn(listOf(row("discovered")))
        whenever(hubs.subscribe(any(), any(), any(), any(), any())).thenReturn(500)
        val manager = WebsubManager(rows, hubs, subs, BASE_URL)
        manager.tick()
        verify(rows, never()).save(any<WebsubEntity>())
    }

    @Test
    fun lowStatusLeavesRow() {
        whenever(rows.findAll()).thenReturn(listOf(row("discovered")))
        whenever(hubs.subscribe(any(), any(), any(), any(), any())).thenReturn(150)
        val manager = WebsubManager(rows, hubs, subs, BASE_URL)
        manager.tick()
        verify(rows, never()).save(any<WebsubEntity>())
    }

    @Test
    fun emptyDueListDoesNothing() {
        whenever(rows.findAll()).thenReturn(emptyList())
        val manager = WebsubManager(rows, hubs, subs, BASE_URL)
        manager.tick()
        verifyNoInteractions(hubs)
    }

    @Test
    fun callbackUrlCarriesToken() {
        val id = UUID.randomUUID()
        val url = websubCallbackUrl(BASE_URL, id, "sekret")
        assertEquals("https://app.example.com/websub/callback/$id?token=sekret", url)
    }

    private fun row(status: String): WebsubEntity = WebsubEntity(
        feedId = UUID.randomUUID(),
        hubUrl = "https://hub.example.com/push",
        topicUrl = "https://example.com/rss.xml",
        secret = "sekret",
        status = status,
    )
}
