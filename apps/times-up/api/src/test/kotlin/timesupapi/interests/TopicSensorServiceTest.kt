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

    @Test
    fun `multi-word labels are quoted in the sensor url`() {
        val service = TopicSensorService(feeds, subs, flags)
        val url = service.buildUrl("local news")
        assertTrue(url.contains("%22local+news%22+when%3A1d"), url)
        assertTrue(service.buildUrl("energy").contains("q=energy+when%3A1d"))
    }

    @Test
    fun `enabled sensors create a feed when none exists yet`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        val saved = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://news.google.com/rss/search?q=energy")
        whenever(feeds.findByXmlUrl(any())).thenReturn(null)
        whenever(feeds.save(any<FeedEntity>())).thenReturn(saved)
        whenever(subs.existsByUserIdAndFeedId(userId, saved.id!!)).thenReturn(false)
        val service = TopicSensorService(feeds, subs, flags)

        assertEquals(saved, service.createSensor(userId, "Energy"))

        verify(feeds).save(any<FeedEntity>())
        verify(subs).save(any())
    }

    @Test
    fun `enabled sensors skip the subscription when one already exists`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://news.google.com/rss/search?q=energy")
        whenever(feeds.findByXmlUrl(any())).thenReturn(feed)
        whenever(subs.existsByUserIdAndFeedId(userId, feed.id!!)).thenReturn(true)
        val service = TopicSensorService(feeds, subs, flags)

        assertEquals(feed, service.createSensor(userId, "Energy"))

        verify(subs, never()).save(any())
    }

    @Test
    fun `rotation creates at most five sensors`() {
        whenever(flags.flags()).thenReturn(InterestFlags(true, true, true, true))
        val feed = FeedEntity(id = UUID.randomUUID(), xmlUrl = "https://news.google.com/rss/search?q=a")
        whenever(feeds.findByXmlUrl(any())).thenReturn(feed)
        whenever(subs.existsByUserIdAndFeedId(userId, feed.id!!)).thenReturn(true)
        val service = TopicSensorService(feeds, subs, flags)

        val created = service.rotate(userId, listOf("a", "b", "c", "d", "e", "f"))

        assertEquals(5, created.size)
    }
}
