package timesupapi.newsletter

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.articles.ArticleEntity
import timesupapi.articles.ArticleMaintenanceRepo
import timesupapi.articles.ArticleRepo
import timesupapi.feeds.FeedEntity
import timesupapi.feeds.FeedRepo
import timesupapi.feeds.SubscriptionEntity
import timesupapi.feeds.SubscriptionRepo
import timesupapi.ingest.PendingApply
import timesupapi.platform.ApiException
import timesupapi.storage.BodyStore
import java.time.Instant
import java.util.Optional
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

class NewsletterServiceTest {
    private val addresses: NewsletterAddressRepo = mock()
    private val senders: NewsletterSenderRepo = mock()
    private val feeds: FeedRepo = mock()
    private val subscriptions: SubscriptionRepo = mock()
    private val articles: ArticleRepo = mock()
    private val maintenance: ArticleMaintenanceRepo = mock()
    private val pendingApply: PendingApply = mock()
    private val bodyStore: BodyStore = mock()
    private val userId: UUID = UUID.randomUUID()
    private val feedId: UUID = UUID.randomUUID()
    private val now: Instant = Instant.parse("2026-12-01T10:00:00Z")
    private val policies: timesupapi.policy.SourcePolicyService = mock()
    private val service = NewsletterService(
        addresses,
        senders,
        feeds,
        subscriptions,
        articles,
        maintenance,
        pendingApply,
        bodyStore,
        NewsletterRateLimiter(),
        mock(),
        policies,
        mock(),
    ).apply { clock = { now } }
    private val addressService = NewsletterAddressService(addresses, senders).apply { clock = { now } }

    private fun mail(from: String = "alice@substack.com") = InboundMail(
        fromAddress = from,
        fromName = "Alice",
        subject = "Issue 1",
        messageId = "m1@x",
        textBody = "hello body",
    )

    private fun address(token: String = "tok123", enabled: Boolean = true): NewsletterAddressEntity {
        whenever(addresses.findByTokenHash(sha256Hex(token)))
            .thenReturn(
                NewsletterAddressEntity(
                    id = UUID.randomUUID(),
                    userId = userId,
                    tokenHash = sha256Hex(token),
                    enabled = enabled,
                ),
            )
        return NewsletterAddressEntity(userId = userId, tokenHash = sha256Hex(token), enabled = enabled)
    }

    private fun stubFeedSave() {
        whenever(feeds.findByXmlUrl(any())).thenReturn(null)
        whenever(feeds.save(any<FeedEntity>())).thenAnswer { inv ->
            (inv.arguments[0] as FeedEntity).apply { id = feedId }
        }
    }

    private fun stubArticleSave() {
        whenever(articles.findByFeedIdAndGuid(any(), any())).thenReturn(null)
        whenever(articles.save(any<ArticleEntity>())).thenAnswer { inv -> inv.arguments[0] }
    }

    @Test
    fun pausedNewsletterKindDropsMail() {
        address()
        whenever(policies.isPaused(userId, "newsletter")).thenReturn(true)
        val result = service.receive("tok123", mail())
        assertEquals("paused", result.status)
        verify(articles, never()).save(any<ArticleEntity>())
    }

    @Test
    fun unknownOrDisabledTokenIs404() {
        whenever(addresses.findByTokenHash(any())).thenReturn(null)
        val err = assertFailsWith<ApiException> { service.receive("nope", mail()) }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
        address(enabled = false)
        assertFailsWith<ApiException> { service.receive("tok123", mail()) }
    }

    @Test
    fun pendingSenderIngestsWithoutSubscription() {
        address()
        whenever(senders.findByUserIdAndEmail(userId, "alice@substack.com")).thenReturn(null)
        whenever(senders.save(any<NewsletterSenderEntity>())).thenAnswer { inv ->
            (inv.arguments[0] as NewsletterSenderEntity).apply { id = UUID.randomUUID() }
        }
        stubFeedSave()
        stubArticleSave()
        val result = service.receive("tok123", mail())
        assertEquals("pending", result.status)
        verify(subscriptions, never()).save(any<SubscriptionEntity>())
        verify(articles).save(any<ArticleEntity>())
        verify(bodyStore).put(any(), any())
    }

    @Test
    fun concurrentFirstDeliveryAdoptsRacedSenderRow() {
        address()
        val raced = NewsletterSenderEntity(
            id = UUID.randomUUID(),
            userId = userId,
            email = "alice@substack.com",
            status = NewsletterSenderEntity.STATUS_PENDING,
        )
        whenever(senders.findByUserIdAndEmail(userId, "alice@substack.com")).thenReturn(null, raced)
        whenever(senders.save(any<NewsletterSenderEntity>()))
            .thenThrow(org.springframework.dao.DataIntegrityViolationException("dup"))
            .thenAnswer { inv -> inv.arguments[0] }
        stubFeedSave()
        stubArticleSave()
        val result = service.receive("tok123", mail())
        assertEquals("pending", result.status)
    }

    @Test
    fun approvedSenderSubscribesAndIngests() {
        address()
        val approved = NewsletterSenderEntity(
            id = UUID.randomUUID(),
            userId = userId,
            email = "alice@substack.com",
            status = NewsletterSenderEntity.STATUS_APPROVED,
        )
        whenever(senders.findByUserIdAndEmail(userId, "alice@substack.com")).thenReturn(approved)
        whenever(senders.save(any<NewsletterSenderEntity>())).thenAnswer { inv -> inv.arguments[0] }
        stubFeedSave()
        stubArticleSave()
        whenever(subscriptions.existsByUserIdAndFeedId(userId, feedId)).thenReturn(false)
        val result = service.receive("tok123", mail())
        assertEquals("ingested", result.status)
        verify(subscriptions).save(any<SubscriptionEntity>())
    }

    @Test
    fun blockedSenderIsDropped() {
        address()
        val blocked = NewsletterSenderEntity(
            id = UUID.randomUUID(),
            userId = userId,
            email = "alice@substack.com",
            status = NewsletterSenderEntity.STATUS_BLOCKED,
        )
        whenever(senders.findByUserIdAndEmail(userId, "alice@substack.com")).thenReturn(blocked)
        whenever(senders.save(any<NewsletterSenderEntity>())).thenAnswer { inv -> inv.arguments[0] }
        val result = service.receive("tok123", mail())
        assertEquals("blocked", result.status)
        verify(articles, never()).save(any<ArticleEntity>())
    }

    @Test
    fun rateWindowPrunesAfterAnHour() {
        address()
        val approved = NewsletterSenderEntity(
            id = UUID.randomUUID(),
            userId = userId,
            email = "alice@substack.com",
            status = NewsletterSenderEntity.STATUS_APPROVED,
        )
        whenever(senders.findByUserIdAndEmail(userId, "alice@substack.com")).thenReturn(approved)
        whenever(senders.save(any<NewsletterSenderEntity>())).thenAnswer { inv -> inv.arguments[0] }
        stubFeedSave()
        stubArticleSave()
        whenever(subscriptions.existsByUserIdAndFeedId(any(), any())).thenReturn(true)
        repeat(30) { service.receive("tok123", mail()) }
        service.clock = { now.plusSeconds(7_200) }
        assertEquals("ingested", service.receive("tok123", mail()).status)
    }

    @Test
    fun oversizeAndBadSenderRejected() {
        address()
        val big = mail().copy(textBody = "x".repeat(2_000_001))
        assertEquals(413, assertFailsWith<ApiException> { service.receive("tok123", big) }.status.value())
        assertEquals(
            HttpStatus.BAD_REQUEST,
            assertFailsWith<ApiException> {
                service.receive("tok123", mail("not-an-email"))
            }.status,
        )
    }

    @Test
    fun rateLimitTripsAfterThirtyPerHour() {
        address()
        val approved = NewsletterSenderEntity(
            id = UUID.randomUUID(),
            userId = userId,
            email = "alice@substack.com",
            status = NewsletterSenderEntity.STATUS_APPROVED,
        )
        whenever(senders.findByUserIdAndEmail(userId, "alice@substack.com")).thenReturn(approved)
        whenever(senders.save(any<NewsletterSenderEntity>())).thenAnswer { inv -> inv.arguments[0] }
        stubFeedSave()
        stubArticleSave()
        whenever(subscriptions.existsByUserIdAndFeedId(any(), any())).thenReturn(true)
        repeat(30) { service.receive("tok123", mail()) }
        val err = assertFailsWith<ApiException> { service.receive("tok123", mail()) }
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, err.status)
    }

    @Test
    fun approveSubscribesOnlyForOwner() {
        val senderId = UUID.randomUUID()
        val sender = NewsletterSenderEntity(id = senderId, userId = userId, email = "alice@substack.com")
        whenever(senders.findById(senderId)).thenReturn(Optional.of(sender))
        whenever(senders.save(any<NewsletterSenderEntity>())).thenAnswer { inv -> inv.arguments[0] }
        whenever(feeds.findByXmlUrl("newsletter:$userId:alice@substack.com"))
            .thenReturn(
                FeedEntity(id = feedId, xmlUrl = "newsletter:$userId:alice@substack.com", sourceKind = "newsletter"),
            )
        whenever(subscriptions.existsByUserIdAndFeedId(userId, feedId)).thenReturn(false)
        service.approve(userId, senderId)
        assertEquals(NewsletterSenderEntity.STATUS_APPROVED, sender.status)
        verify(subscriptions).save(any<SubscriptionEntity>())
        val err = assertFailsWith<ApiException> { service.approve(UUID.randomUUID(), senderId) }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun blockUnsubscribes() {
        val senderId = UUID.randomUUID()
        val sender = NewsletterSenderEntity(id = senderId, userId = userId, email = "alice@substack.com")
        whenever(senders.findById(senderId)).thenReturn(Optional.of(sender))
        whenever(senders.save(any<NewsletterSenderEntity>())).thenAnswer { inv -> inv.arguments[0] }
        whenever(feeds.findByXmlUrl("newsletter:$userId:alice@substack.com"))
            .thenReturn(
                FeedEntity(id = feedId, xmlUrl = "newsletter:$userId:alice@substack.com", sourceKind = "newsletter"),
            )
        service.block(userId, senderId)
        assertEquals(NewsletterSenderEntity.STATUS_BLOCKED, sender.status)
        verify(subscriptions).deleteByUserIdAndFeedId(userId, feedId)
    }

    @Test
    fun htmlOversizeRejectedAndExistingDisplayNameKept() {
        address()
        val bigHtml = mail().copy(htmlBody = "x".repeat(2_000_001))
        assertEquals(413, assertFailsWith<ApiException> { service.receive("tok123", bigHtml) }.status.value())
        val named = NewsletterSenderEntity(
            id = UUID.randomUUID(),
            userId = userId,
            email = "alice@substack.com",
            displayName = "Alice",
            status = NewsletterSenderEntity.STATUS_APPROVED,
        )
        whenever(senders.findByUserIdAndEmail(userId, "alice@substack.com")).thenReturn(named)
        whenever(senders.save(any<NewsletterSenderEntity>())).thenAnswer { inv -> inv.arguments[0] }
        stubFeedSave()
        stubArticleSave()
        whenever(subscriptions.existsByUserIdAndFeedId(any(), any())).thenReturn(true)
        service.receive("tok123", mail().copy(fromName = "Other Name"))
        assertEquals("Alice", named.displayName)
        whenever(senders.findByUserIdOrderByLastSeenAtDesc(userId)).thenReturn(listOf(named))
        val json = service.sendersFor(userId).first()
        assertEquals(named.id.toString(), json.id)
        assertEquals("Alice", json.displayName)
    }

    @Test
    fun htmlOnlyOversizeRejected() {
        address()
        val bigHtmlOnly = mail().copy(textBody = null, htmlBody = "x".repeat(2_000_001))
        assertEquals(413, assertFailsWith<ApiException> { service.receive("tok123", bigHtmlOnly) }.status.value())
    }

    @Test
    fun subjectTooLongAndSpacedSenderRejected() {
        address()
        val longSubject = mail().copy(subject = "x".repeat(501))
        assertEquals(
            HttpStatus.BAD_REQUEST,
            assertFailsWith<ApiException> {
                service.receive("tok123", longSubject)
            }.status,
        )
        assertEquals(
            HttpStatus.BAD_REQUEST,
            assertFailsWith<ApiException> {
                service.receive("tok123", mail("a b@x.io"))
            }.status,
        )
    }

    @Test
    fun approveUnknownSenderIs404() {
        val missing = UUID.randomUUID()
        whenever(senders.findById(missing)).thenReturn(Optional.empty())
        assertEquals(HttpStatus.NOT_FOUND, assertFailsWith<ApiException> { service.approve(userId, missing) }.status)
    }

    @Test
    fun blockWithoutFeedStillBlocks() {
        val senderId = UUID.randomUUID()
        val sender = NewsletterSenderEntity(id = senderId, userId = userId, email = "alice@substack.com")
        whenever(senders.findById(senderId)).thenReturn(Optional.of(sender))
        whenever(senders.save(any<NewsletterSenderEntity>())).thenAnswer { inv -> inv.arguments[0] }
        whenever(feeds.findByXmlUrl(any())).thenReturn(null)
        service.block(userId, senderId)
        assertEquals(NewsletterSenderEntity.STATUS_BLOCKED, sender.status)
    }

    @Test
    fun sendersForMapsNullIdAndName() {
        val bare = NewsletterSenderEntity(email = "bare@x.io")
        whenever(senders.findByUserIdOrderByLastSeenAtDesc(userId)).thenReturn(listOf(bare))
        val json = service.sendersFor(userId).first()
        assertEquals("", json.id)
        assertEquals(null, json.displayName)
    }

    @Test
    fun addressCreatedWithHashedTokenAndRegenerated() {
        whenever(addresses.findByUserId(userId)).thenReturn(null)
        whenever(addresses.save(any<NewsletterAddressEntity>())).thenAnswer { inv ->
            (inv.arguments[0] as NewsletterAddressEntity).apply { id = UUID.randomUUID() }
        }
        whenever(senders.findByUserIdOrderByLastSeenAtDesc(userId)).thenReturn(emptyList())
        val created = addressService.addressFor(userId)
        assertTrue(created.enabled)
        val token = created.token ?: error("token missing")
        assertTrue(token.isNotBlank())
        assertTrue((created.inboundPath ?: "").contains(token))
        val captor = org.mockito.kotlin.argumentCaptor<NewsletterAddressEntity>()
        verify(addresses).save(captor.capture())
        assertNotEquals(token, captor.firstValue.tokenHash)
        assertEquals(sha256Hex(token), captor.firstValue.tokenHash)
    }

    @Test
    fun regenerateWithVanishingAddressIs404AndDisableAbsentIsNoop() {
        whenever(addresses.findByUserId(userId)).thenReturn(null)
        whenever(addresses.save(any<NewsletterAddressEntity>())).thenAnswer { inv ->
            (inv.arguments[0] as NewsletterAddressEntity).apply { id = UUID.randomUUID() }
        }
        whenever(senders.findByUserIdOrderByLastSeenAtDesc(userId)).thenReturn(emptyList())
        assertEquals(HttpStatus.NOT_FOUND, assertFailsWith<ApiException> { addressService.regenerate(userId) }.status)
        whenever(addresses.findByUserId(userId)).thenReturn(null)
        addressService.disable(userId)
    }

    @Test
    fun existingAddressHidesTokenAndRegenerateRotates() {
        val existing =
            NewsletterAddressEntity(
                id = UUID.randomUUID(),
                userId = userId,
                tokenHash = sha256Hex("old"),
                enabled = true,
            )
        whenever(addresses.findByUserId(userId)).thenReturn(existing)
        whenever(addresses.save(any<NewsletterAddressEntity>())).thenAnswer { inv -> inv.arguments[0] }
        whenever(senders.findByUserIdOrderByLastSeenAtDesc(userId)).thenReturn(emptyList())
        val shown = addressService.addressFor(userId)
        assertEquals(null, shown.token)
        val rotated = addressService.regenerate(userId)
        assertNotEquals("old", rotated.token)
        assertNotEquals(sha256Hex("old"), existing.tokenHash)
        addressService.disable(userId)
        assertTrue(!existing.enabled)
    }
}
