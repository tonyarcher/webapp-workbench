package timesupapi.websub

import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.time.Instant
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val TWELVE_HOURS_SECONDS = 12L * 60L * 60L
private const val TWO_DAYS_SECONDS = 2L * 24L * 60L * 60L
private const val TINY_LEASE_SECONDS = 10L
private const val HUGE_LEASE_SECONDS = 1_000_000_000L

class WebsubServiceTest {
    private val rows: WebsubRepo = mock()
    private val service = WebsubService(rows)
    private val now = Instant.parse("2026-12-01T00:00:00Z")

    @Test
    fun discoveredIsDue() {
        assertTrue(service.needsSubscribe(row("discovered"), now))
    }

    @Test
    fun freshPendingIsNotDue() {
        assertFalse(service.needsSubscribe(row("pending", updatedAt = now), now))
    }

    @Test
    fun stalePendingIsDue() {
        assertTrue(service.needsSubscribe(row("pending", updatedAt = now.minusSeconds(11L * 60L)), now))
    }

    @Test
    fun expiringWithinMarginIsDue() {
        val row = row("active", now.plusSeconds(TWELVE_HOURS_SECONDS))
        assertTrue(service.needsSubscribe(row, now))
    }

    @Test
    fun freshLeaseIsNotDue() {
        val row = row("active", now.plusSeconds(TWO_DAYS_SECONDS))
        assertFalse(service.needsSubscribe(row, now))
    }

    @Test
    fun expiredLeaseIsDue() {
        val row = row("active", now.minusSeconds(TWELVE_HOURS_SECONDS))
        assertTrue(service.needsSubscribe(row, now))
    }

    @Test
    fun unknownStatusIsNotDue() {
        assertFalse(service.needsSubscribe(row("failed"), now))
    }

    @Test
    fun missingLeaseIsDue() {
        assertTrue(service.needsSubscribe(row("active"), now))
    }

    @Test
    fun subscribeClampsTinyLease() {
        whenever(rows.save(any<WebsubEntity>())).thenAnswer { it.getArgument(0) }
        val saved = service.verifiedSubscribe(row("discovered"), TINY_LEASE_SECONDS, now)
        assertEquals("active", saved.status)
        assertEquals(now.plusSeconds(WebsubService.LEASE_MIN_SECONDS), saved.leaseExpiresAt)
    }

    @Test
    fun subscribeDefaultsMissingLease() {
        whenever(rows.save(any<WebsubEntity>())).thenAnswer { it.getArgument(0) }
        val saved = service.verifiedSubscribe(row("discovered"), null, now)
        assertEquals(now.plusSeconds(WebsubService.LEASE_DEFAULT_SECONDS), saved.leaseExpiresAt)
    }

    @Test
    fun subscribeClampsHugeLease() {
        whenever(rows.save(any<WebsubEntity>())).thenAnswer { it.getArgument(0) }
        val saved = service.verifiedSubscribe(row("pending"), HUGE_LEASE_SECONDS, now)
        assertEquals(now.plusSeconds(WebsubService.LEASE_MAX_SECONDS), saved.leaseExpiresAt)
    }

    @Test
    fun unsubscribeDeletesRow() {
        val row = row("active", now.plusSeconds(TWO_DAYS_SECONDS))
        service.verifiedUnsubscribe(row)
        verify(rows).delete(row)
    }

    @Test
    fun statusPollingWhenMissing() {
        whenever(rows.findById(any())).thenReturn(java.util.Optional.empty())
        val status = service.statusFor(UUID.randomUUID())
        assertEquals(WebsubService.POLLING, status.status)
        assertNull(status.hubUrl)
        assertNull(status.leaseExpiresAt)
    }

    @Test
    fun activeFeedIdsOnlyFresh() {
        val fresh = row("active", now.plusSeconds(TWO_DAYS_SECONDS))
        val stale = row("active", now.minusSeconds(TWELVE_HOURS_SECONDS))
        whenever(rows.findAll()).thenReturn(listOf(fresh, stale, row("active"), row("discovered")))
        val ids = service.activeFeedIds(now)
        assertEquals(setOf(fresh.feedId), ids)
    }

    @Test
    fun statusForRow() {
        val lease = now.plusSeconds(TWO_DAYS_SECONDS)
        whenever(rows.findById(any())).thenReturn(java.util.Optional.of(row("active", lease)))
        val status = service.statusFor(UUID.randomUUID())
        assertEquals("active", status.status)
        assertEquals("https://hub.example.com/push", status.hubUrl)
        assertEquals(lease.toEpochMilli(), status.leaseExpiresAt)
    }

    @Test
    fun statusForRowWithoutLease() {
        whenever(rows.findById(any())).thenReturn(java.util.Optional.of(row("pending")))
        val status = service.statusFor(UUID.randomUUID())
        assertEquals("pending", status.status)
        assertNull(status.leaseExpiresAt)
    }

    private fun row(status: String, lease: Instant? = null, updatedAt: Instant = now): WebsubEntity = WebsubEntity(
        feedId = UUID.randomUUID(),
        hubUrl = "https://hub.example.com/push",
        topicUrl = "https://example.com/rss.xml",
        secret = "secret",
        leaseExpiresAt = lease,
        status = status,
        updatedAt = updatedAt,
    )
}
