package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionRepo
import timesupapi.platform.ApiException
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

@ExtendWith(MockitoExtension::class)
class TopicSensorServiceTest {
    @Mock
    lateinit var feeds: FeedRepo

    @Mock
    lateinit var subs: SubscriptionRepo

    @Mock
    lateinit var flags: InterestFlagsService

    private val userId = UUID.randomUUID()

    @Test
    fun `sensor flag off blocks creation and rotation`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, false, true))
        val service = TopicSensorService(feeds, subs, flags)

        val error = assertThrows<ApiException> { service.createSensor(userId, "Energy") }

        assertEquals(HttpStatus.NOT_FOUND, error.status)
        assertTrue(service.rotate(userId, listOf("Energy")).isEmpty())
        verifyNoInteractions(feeds, subs)
    }

    @Test
    fun `enabled sensors reuse a feed and create one subscription`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://news.google.com/rss/search?q=energy")
        whenever(feeds.findByXmlUrl(any())).thenReturn(feed)
        whenever(subs.existsByUserIdAndFeedId(userId, feed.id!!)).thenReturn(false)
        val service = TopicSensorService(feeds, subs, flags)

        assertEquals(feed, service.createSensor(userId, "Energy"))

        verify(feeds, never()).save(any<FeedEntity>())
        verify(subs).save(any())
    }
}
