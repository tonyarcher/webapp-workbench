package timesupapi.newsletter

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.dao.DataIntegrityViolationException
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionEntity
import timesupapi.feeds.SubscriptionRepo
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class NewsletterFeedFactoryTest {
    private val feeds: FeedRepo = mock()
    private val subscriptions: SubscriptionRepo = mock()
    private val factory = NewsletterFeedFactory(feeds, subscriptions)
    private val sender = NewsletterSenderEntity(email = "alice@substack.com", displayName = "Alice")

    @Test
    fun existingFeedReused() {
        val existing =
            FeedEntity(
                id = UUID.randomUUID(),
                xmlUrl = "newsletter:00000000-0000-0000-0000-000000000000:alice@substack.com",
                sourceKind = "newsletter",
            )
        whenever(
            feeds.findByXmlUrl("newsletter:00000000-0000-0000-0000-000000000000:alice@substack.com"),
        ).thenReturn(existing)
        assertEquals(existing.id, factory.feedFor(sender).id)
        verify(feeds, never()).save(any<FeedEntity>())
    }

    @Test
    fun blankDisplayNameFallsBackToEmailTitle() {
        whenever(feeds.findByXmlUrl(any())).thenReturn(null)
        whenever(feeds.save(any<FeedEntity>())).thenAnswer { inv -> inv.arguments[0] }
        val blankNamed = NewsletterSenderEntity(email = "alice@substack.com", displayName = "  ")
        assertEquals("alice@substack.com", factory.feedFor(blankNamed).title)
    }

    @Test
    fun nullDisplayNameUsesEmailTitle() {
        whenever(feeds.findByXmlUrl(any())).thenReturn(null)
        whenever(feeds.save(any<FeedEntity>())).thenAnswer { inv -> inv.arguments[0] }
        val unnamed = NewsletterSenderEntity(email = "alice@substack.com")
        assertEquals("alice@substack.com", factory.feedFor(unnamed).title)
    }

    @Test
    fun concurrentCreateRaceRefetches() {
        val winner =
            FeedEntity(
                id = UUID.randomUUID(),
                xmlUrl = "newsletter:00000000-0000-0000-0000-000000000000:alice@substack.com",
                sourceKind = "newsletter",
            )
        whenever(
            feeds.findByXmlUrl("newsletter:00000000-0000-0000-0000-000000000000:alice@substack.com"),
        ).thenReturn(null, winner)
        whenever(feeds.save(any<FeedEntity>())).thenThrow(DataIntegrityViolationException("dup"))
        assertEquals(winner.id, factory.feedFor(sender).id)
    }

    @Test
    fun subscribeSkipsNullIdAndExisting() {
        factory.subscribe(UUID.randomUUID(), FeedEntity(xmlUrl = "newsletter:x@y.z"))
        verify(subscriptions, never()).save(any<SubscriptionEntity>())
        val userId = UUID.randomUUID()
        val feed =
            FeedEntity(
                id = UUID.randomUUID(),
                xmlUrl = "newsletter:00000000-0000-0000-0000-000000000000:alice@substack.com",
            )
        whenever(subscriptions.existsByUserIdAndFeedId(userId, feed.id!!)).thenReturn(true)
        factory.subscribe(userId, feed)
        verify(subscriptions, never()).save(any<SubscriptionEntity>())
    }

    @Test
    fun unsubscribeWithoutFeedIsNoop() {
        whenever(feeds.findByXmlUrl(any())).thenReturn(null)
        factory.unsubscribe(UUID.randomUUID(), sender)
        verify(subscriptions, never()).deleteByUserIdAndFeedId(any(), any())
    }
}
