package timesupapi.websub

import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.webhooks.WebhookSender
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals

class WebsubHubClientTest {
    private val sender: WebhookSender = mock()
    private val client = WebsubHubClient(sender)

    @Test
    fun subscribePostsForm() {
        whenever(sender.postForm(any(), any())).thenReturn(202)
        val status = client.subscribe(
            "https://hub.example.com/push",
            "https://example.com/rss.xml",
            "https://app.example.com/websub/callback/1?token=s",
            "sekret",
            3_600L,
        )
        assertEquals(202, status)
        val bodies = argumentCaptor<String>()
        verify(sender).postForm(any(), bodies.capture())
        val body = bodies.firstValue
        assertContains(body, "hub.mode=subscribe")
        assertContains(body, "hub.topic=https%3A%2F%2Fexample.com%2Frss.xml")
        assertContains(body, "hub.secret=sekret")
        assertContains(body, "hub.lease_seconds=3600")
    }

    @Test
    fun unsubscribePostsForm() {
        whenever(sender.postForm(any(), any())).thenReturn(202)
        val status = client.unsubscribe(
            "https://hub.example.com/push",
            "https://example.com/rss.xml",
            "https://app.example.com/websub/callback/1?token=s",
        )
        assertEquals(202, status)
        val bodies = argumentCaptor<String>()
        verify(sender).postForm(any(), bodies.capture())
        assertContains(bodies.firstValue, "hub.mode=unsubscribe")
    }
}
